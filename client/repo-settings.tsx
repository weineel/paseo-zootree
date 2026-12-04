import { useRpc } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, TextInput } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { View, type TextInput as NativeTextInput, type TextStyle } from "react-native";
import { repoManageRpc, type Board } from "../shared/rpc.ts";
import { tokens } from "./design-system.ts";
import { Button, Field, FormFrame, FormModal, Glyph, Label, Note, Row, useColors, useModalDismiss, useUi } from "./ui.tsx";

type Request = { kind: "add"; path: string; name?: string } | { kind: "remove"; name: string };
type Pending = { operationId?: string; request: Request };
type Result = { operationId?: string; repoName?: string; error?: string };
type Feedback = { failure?: string | null; notice?: string | null };
type Dialog = "add" | { name: string } | null;

function directoryName(path: string) {
  return path.trim().replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) ?? "";
}

export function RepoSettings({ hostId, board, loading, refreshing, error, refresh }: {
  hostId: string; board?: Board; loading: boolean; refreshing: boolean; error: Error | null;
  refresh: () => Promise<unknown>;
}) {
  const c = useColors();
  const ui = useUi();
  const cache = useQueryClient();
  const manage = useRpc(repoManageRpc);
  const pendingKey = ["zootree", "repo-operation", hostId];
  const feedbackKey = ["zootree", "repo-feedback", hostId];
  const pending = useQuery<Pending | null>({
    queryKey: pendingKey, queryFn: async () => null, enabled: false, initialData: null, gcTime: Infinity,
  });
  const [dialog, setDialog] = useState<Dialog>(null);
  const [path, setPath] = useState("");
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInput = useRef<NativeTextInput>(null);
  const feedback = useQuery<Feedback>({ queryKey: feedbackKey, queryFn: async () => ({}), enabled: false, initialData: {}, gcTime: Infinity });
  const { failure, notice } = feedback.data;
  const setFailure = (failure: string | null) => cache.setQueryData<Feedback>(feedbackKey, (previous) => ({ ...previous, failure }));
  const setNotice = (notice: string | null) => cache.setQueryData<Feedback>(feedbackKey, (previous) => ({ ...previous, notice }));
  const finish = useCallback(async (request: Request, result: Result) => {
    await cache.invalidateQueries({ queryKey: ["zootree", "board", hostId] });
    cache.setQueryData(["zootree", "repo-operation", hostId], null);
    if (result.error) {
      cache.setQueryData(["zootree", "repo-feedback", hostId], { failure: result.error });
      return;
    }
    setDialog(null);
    cache.setQueryData(["zootree", "repo-feedback", hostId], {
      notice: request.kind === "add" ? `已添加仓库 ${result.repoName ?? request.name ?? directoryName(request.path)}。` : `已移除仓库 ${request.name} 的登记。`,
    });
  }, [cache, hostId]);
  const mutation = useMutation({
    mutationFn: (request: Request) => manage(request),
    onSuccess: async (result, request) => {
      if (result.operationId) cache.setQueryData(pendingKey, { operationId: result.operationId, request });
      else await finish(request, result);
    },
    onError: (error) => { cache.setQueryData(pendingKey, null); setFailure(error.message); },
  });
  const tracked = pending.data;
  const tracking = useQuery({
    queryKey: ["zootree", "repo-operation-status", hostId, tracked?.operationId],
    queryFn: () => manage({ kind: "status", operationId: tracked!.operationId! }),
    enabled: !!tracked?.operationId, retry: false,
    refetchInterval: (query) => query.state.data?.operationId ? 1000 : false,
  });
  useEffect(() => {
    if (tracked?.operationId && tracking.data && !tracking.data.operationId) void finish(tracked.request, tracking.data);
  }, [tracked, tracking.data, finish]);
  useModalDismiss(dialog !== null, () => setDialog(null));
  const busy = mutation.isPending || !!tracked;
  const repos = board?.repos ?? [];
  const query = search.trim().toLowerCase();
  const visibleRepos = query ? repos.filter((repo) => repo.name.toLowerCase().includes(query) || repo.path.toLowerCase().includes(query)) : repos;
  const listingError = error?.message ?? board?.reposError ?? board?.diagnostics.error;
  const nameError = name.trim() && !/^[a-zA-Z0-9_-]+$/.test(name.trim()) ? "名称只能包含英文字母、数字、连字符和下划线。" : undefined;
  const removal = typeof dialog === "object" && dialog !== null ? dialog : null;
  const removingRepo = repos.find((repo) => repo.name === removal?.name);
  const blocked = removingRepo?.blockedBy ?? [];
  const submit = (request: Request) => {
    if (busy || cache.getQueryData<Pending | null>(pendingKey)) return;
    setFailure(null); setNotice(null);
    cache.setQueryData(pendingKey, { request });
    mutation.mutate(request);
  };
  const pendingMessage = (tracked?.request ?? mutation.variables)?.kind === "remove" ? "正在移除仓库登记…" : "正在添加仓库…";
  const toolbarHeight = ui.touch ? Math.round(tokens.control.touch * ui.scale) + 2 : 32;
  const operationState = <>
    {busy && <Label muted>{pendingMessage}</Label>}
    {tracked && tracking.error && <View style={{ gap: 8 }}>
      <Note danger>暂时无法确认操作结果：{tracking.error.message}。请核对仓库列表，或重试查询。</Note>
      <Row><Button label="重试查询" disabled={tracking.isFetching} onPress={() => void tracking.refetch()} />
        <Button label="刷新仓库列表" disabled={refreshing} onPress={() => void refresh()} /></Row>
    </View>}
    {failure && <Note danger>{failure}</Note>}
  </>;
  return <SettingsSection title="仓库管理">
    <View style={{ gap: tokens.space.sm }}>
      <Row style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <Row style={{ flex: 1, minWidth: 0, maxWidth: 360, minHeight: toolbarHeight, flexWrap: "nowrap", gap: tokens.space.xs,
          paddingLeft: tokens.space.sm, paddingRight: tokens.space.xs, borderWidth: 1, borderRadius: tokens.radius.field,
          borderColor: searchFocused ? c.accent : c.border, backgroundColor: c.surface0 }}>
          <Glyph name="Search" muted />
          <TextInput ref={searchInput} accessibilityLabel="搜索仓库" placeholder="搜索仓库名或路径" placeholderTextColor={c.foregroundMuted}
            value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
            onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
            style={{ flex: 1, minWidth: 0, alignSelf: "stretch", color: c.foreground, fontSize: Math.round(tokens.type.body[0] * ui.scale),
              paddingHorizontal: tokens.space.xs, paddingVertical: 4, ...(ui.platform === "web" ? { outlineStyle: "none" } : {}) } as TextStyle} />
          {!!search && <Button label="清空仓库搜索" icon="X" iconOnly kind="plain" small onPress={() => {
            setSearch(""); searchInput.current?.focus();
          }} />}
        </Row>
        <Button label="添加仓库" icon="Plus" primary style={{ minHeight: toolbarHeight }} disabled={busy} onPress={() => {
          setPath(""); setName(""); setNameEdited(false); setFailure(null); setNotice(null); mutation.reset(); setDialog("add");
        }} />
      </Row>
      <SettingsCard testID="zootree-repository-settings-card">
        {loading && <View style={{ padding: tokens.space.md }}><Label muted>正在读取仓库列表…</Label></View>}
        {!loading && !listingError && repos.length === 0 && <View style={{ padding: tokens.space.md, gap: tokens.space.xs }}>
          <Label bold>尚未登记仓库</Label><Label muted>添加 Git 仓库后，即可创建 TODO 任务。</Label>
        </View>}
        {repos.length > 0 && visibleRepos.length === 0 && <View style={{ padding: tokens.space.md }}>
          <Label muted>没有匹配的仓库。</Label>
        </View>}
        {visibleRepos.map((repo) => {
          const occupied = repo.blockedBy ?? [];
          return <View key={repo.name} testID={`zootree-repo-${repo.name}`} style={{ flexDirection: "row", alignItems: "center",
            paddingLeft: tokens.space.lg, paddingRight: tokens.space.sm, paddingVertical: 6, gap: tokens.space.sm }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Label bold>{repo.name}</Label>
              <Label muted mono variant="small" selectable>{repo.path}</Label>
              {occupied.length > 0 && <Label muted variant="small">占用中：{occupied.join("、")}</Label>}
            </View>
            <Button label={`删除仓库 ${repo.name}`} icon="Trash2" iconOnly danger kind="plain" disabled={busy || occupied.length > 0}
              onPress={() => { setFailure(null); setNotice(null); mutation.reset(); setDialog({ name: repo.name }); }} />
          </View>;
        })}
        {listingError && <View style={{ padding: tokens.space.md, gap: tokens.space.sm }}><Label danger>读取仓库列表失败：{listingError}</Label>
          <Row><Button label="重试读取仓库" disabled={refreshing} onPress={() => void refresh()} /></Row></View>}
      </SettingsCard>
      {!dialog && operationState}
      {notice && <Label>{notice}</Label>}
    </View>
    <FormModal title={dialog === "add" ? "添加仓库" : "移除仓库登记"} open={dialog !== null}
      size={dialog === "add" ? "form" : "confirmation"} dismissOnBackdrop={dialog === "add"} onRequestClose={() => setDialog(null)}>
      {dialog === "add" ? <FormFrame footer={<Button label="添加" primary icon="Plus" disabled={busy || !path.trim() || !!nameError}
        onPress={() => submit({ kind: "add", path: path.trim(), ...(name.trim() ? { name: name.trim() } : {}) })} />}>
        <Label muted>填写当前 daemon 主机上的 Git 仓库路径。</Label>
        <View pointerEvents={busy ? "none" : "auto"} style={{ gap: 16 }}>
          <Field label="Git 仓库路径" value={path} autoFocus onChange={(value) => {
            setPath(value); if (!nameEdited) setName(directoryName(value));
          }} hint="支持绝对路径或 ~/ 开头的路径。" />
          <Field label="仓库名称" value={name} onChange={(value) => { setNameEdited(true); setName(value); }}
            hint="默认使用目录名，可修改。" error={nameError} />
        </View>
        {operationState}
      </FormFrame> : removal && <FormFrame fitContent footer={<>
        <Button label="保留登记" disabled={busy} onPress={() => setDialog(null)} />
        <Button label="移除登记" danger disabled={busy || blocked.length > 0} onPress={() => submit({ kind: "remove", name: removal.name })} />
      </>}>
        <Label bold>{removal.name}</Label>
        <Label>仅移除仓库登记，源码目录、分支和历史任务会保留。重开历史任务前，需要重新登记此仓库。</Label>
        {blocked.length > 0 && <Note danger>仓库正被任务占用：{blocked.join("、")}。请先完成任务并清理 worktree。</Note>}
        {operationState}
      </FormFrame>}
    </FormModal>
  </SettingsSection>;
}
