import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import { request } from "node:http";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { z } from "zod";
import { branchSwitch, detail, repo, workspace, type Diagnostics } from "../shared/rpc.ts";

export const exec = promisify(execFile);
const minimum = "0.2.3";
const installHelp = "请在 Paseo daemon 主机安装 Zootree 0.2.3，并将 zootree 加入 daemon 的 PATH，或设置 ZOOTREE_PASEO_BIN 为可执行文件绝对路径后重启 daemon。https://github.com/weineel/zootree/releases/tag/v0.2.3";
const operationError = z.object({
  code: z.string(), message: z.string(), switches: z.array(branchSwitch).optional(),
  repos: z.array(z.string()).optional(), operation_id: z.string().optional(),
});
const operation = z.object({
  id: z.string(), status: z.enum(["running", "succeeded", "failed", "canceled"]),
  error: operationError.nullable(),
});
const discovery = z.object({ endpoint: z.string(), token: z.string(), protocol_version: z.number() });
type Endpoint = z.infer<typeof discovery>;

export function message(error: unknown): string {
  if (typeof error === "object" && error !== null && "stderr" in error
      && typeof error.stderr === "string" && error.stderr.trim()) return error.stderr.trim();
  return error instanceof Error ? error.message : String(error);
}

export class ZootreeError extends Error {
  constructor(readonly detail: z.infer<typeof operationError>) {
    super(detail.message);
  }
}

async function findBinary(): Promise<string> {
  const override = process.env.ZOOTREE_PASEO_BIN?.trim();
  if (override && !isAbsolute(override)) throw new Error("ZOOTREE_PASEO_BIN 必须是绝对路径。");
  const executable = process.platform === "win32" ? "zootree.exe" : "zootree";
  const candidates = override ? [override] : (process.env.PATH ?? "").split(delimiter)
    .filter(isAbsolute).map((directory) => join(directory, executable));
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      if ((await stat(candidate)).isFile()) return candidate;
    } catch (error) {
      if (override) throw new Error(`无法执行指定的 Zootree ${override}（${message(error)}）。`);
    }
  }
  throw new Error("Paseo daemon 的 PATH 中找不到 zootree。");
}

export class Zootree {
  private starting: Promise<Endpoint> | undefined;
  private installation: Promise<Diagnostics> | undefined;
  private checkedAt = 0;

  diagnose(): Promise<Diagnostics> {
    if (!this.installation || Date.now() - this.checkedAt > 3000) {
      this.checkedAt = Date.now();
      this.installation = this.readInstallation();
    }
    return this.installation;
  }

  private async readInstallation(): Promise<Diagnostics> {
    const result: Diagnostics = { path: null, version: null, config: null, error: null };
    try {
      result.path = await findBinary();
      const { stdout } = await exec(result.path, ["--version"], { timeout: 8000 });
      const match = /^zootree (0\.2\.(\d+))\s*$/.exec(stdout);
      result.version = /^zootree (\S+)/.exec(stdout)?.[1] ?? stdout.trim();
      if (!match || Number(match[2]) < 3) throw new Error(`Zootree ${result.version} 不兼容，要求 0.2 系列且至少为 ${minimum}。`);
      result.config = (await exec(result.path, ["config", "path"], { timeout: 8000 })).stdout.trim();
      if (!isAbsolute(result.config)) throw new Error("Zootree 未返回绝对配置路径。");
    } catch (error) {
      result.error = `${message(error)} ${installHelp}`;
    }
    return result;
  }

  async list() {
    return z.array(workspace).parse(await this.read("/workspaces?status=pending,in_progress,done,canceled"));
  }

  async repos() {
    return z.array(repo).parse(await this.read("/repos"));
  }

  async info(name: string) {
    return detail.parse(await this.read(`/workspaces/${encodeURIComponent(name)}`));
  }

  async mutate(path: string, body: object): Promise<void> {
    const endpoint = await this.connect();
    let current: z.infer<typeof operation>;
    try {
      current = operation.parse(await this.send(endpoint, path, body));
    } catch (error) {
      if (error instanceof ZootreeError) throw error;
      throw new Error(`无法确认 Zootree 是否收到操作。可用 zootree operations 和刷新看板核对状态。 ${message(error)}`);
    }
    const deadline = Date.now() + 120_000;
    while (current.status === "running") {
      if (Date.now() >= deadline) throw new Error(`Zootree 操作 ${current.id} 仍在运行。使用 zootree operations 核对后刷新。`);
      await delay(250);
      try {
        current = operation.parse(await this.send(endpoint, `/operations/${current.id}`));
      } catch (error) {
        throw new Error(`无法查询 Zootree 操作 ${current.id}。使用 zootree operations 核对。 ${message(error)}`);
      }
    }
    if (current.error) throw new ZootreeError(current.error);
    if (current.status !== "succeeded") throw new Error(`Zootree 操作 ${current.id} 已取消。`);
  }

  private async read(path: string): Promise<unknown> {
    return this.send(await this.connect(), path);
  }

  private connect(): Promise<Endpoint> {
    this.starting ??= this.ensureDaemon().finally(() => { this.starting = undefined; });
    return this.starting;
  }

  private async ensureDaemon(): Promise<Endpoint> {
    const diagnostic = await this.diagnose();
    if (diagnostic.error || !diagnostic.path || !diagnostic.config) throw new Error(diagnostic.error ?? installHelp);
    const discoveryPath = join(dirname(diagnostic.config), "daemon", "v0.2.json");
    const readEndpoint = async () => discovery.parse(JSON.parse(await readFile(discoveryPath, "utf8")));
    const probe = async () => {
      const endpoint = await readEndpoint();
      const info = z.object({
        version: z.string(), protocol_version: z.number(), min_compatible_protocol_version: z.number(),
        capabilities: z.array(z.string()),
      }).parse(await this.send(endpoint, "/status"));
      if (info.version !== diagnostic.version || info.protocol_version < 1
          || info.min_compatible_protocol_version > 1
          || !["read_api", "operations", "branch_switch_confirmation"].every((key) => info.capabilities.includes(key))) {
        throw new Error(`Zootree daemon ${info.version} 与 ${diagnostic.path}（${diagnostic.version}）不兼容。请执行 zootree daemon stop 后重试。`);
      }
      return endpoint;
    };
    try {
      return await probe();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ECONNREFUSED") throw error;
    }
    try {
      await exec(diagnostic.path, ["daemon", "start"], { timeout: 12_000 });
    } catch (error) {
      // The CLI or another consumer can win the startup race.
      try { return await probe(); } catch {
        throw new Error(`无法启动 Zootree daemon（${discoveryPath}）。 ${message(error)}`);
      }
    }
    return probe();
  }

  private send(endpoint: Endpoint, path: string, body?: object): Promise<unknown> {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const address = process.platform === "win32" ? new URL(`http://${endpoint.endpoint}`) : null;
    return new Promise((resolve, reject) => {
      const req = request({
        ...(address ? { hostname: address.hostname, port: address.port } : { socketPath: endpoint.endpoint }),
        path, method: payload === undefined ? "GET" : "POST",
        headers: {
          Authorization: `Bearer ${endpoint.token}`, "X-Zootree-Protocol-Version": "1",
          ...(payload === undefined ? {} : {
            "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload),
          }),
        },
      }, (res) => {
        let raw = "";
        res.setEncoding("utf8");
        res.on("error", reject);
        res.on("data", (chunk: string) => {
          raw += chunk;
          if (raw.length > 16 * 1024 * 1024) req.destroy(new Error("Zootree 响应超过 16 MiB。"));
        });
        res.on("end", () => {
          try {
            const value: unknown = JSON.parse(raw);
            if ((res.statusCode ?? 500) >= 400) throw new ZootreeError(z.object({ error: operationError }).parse(value).error);
            resolve(value);
          } catch (error) { reject(error); }
        });
      });
      req.on("error", reject);
      req.setTimeout(8000, () => req.destroy(new Error(`Zootree 请求超时 ${path}`)));
      req.end(payload);
    });
  }
}
