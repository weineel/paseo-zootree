import { errorMessage, MessageError, msg } from "../shared/messages.ts";
import { useLocale } from "./i18n.ts";
import { useRpc } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Pressable, View, type ViewStyle } from "react-native";
import { branchesRpc, inspectRepoRpc, type Board, type RegisteredSelection } from "../shared/rpc.ts";
import { useLogMessage } from "./board-logs.ts";
import { tokens } from "./design-system.ts";
import { directoryName, RepositoryFields, useRepositoryInput } from "./repository-fields.tsx";
import { Button, Field, Glyph, Label, Note, Row, useColors, useUi } from "./ui.tsx";

type Repository = Board["repos"][number];
type RepoSource = { name: string; path: string } | { pending: true; name?: string; path: string };
export type RepoChoice = { source: RepoSource; branch: string; valid: boolean };

export function repoChoice(saved: RegisteredSelection): RepoChoice {
  return { source: { name: saved.name, path: saved.path }, branch: saved.target_branch, valid: false };
}

function keyFor(source: RepoSource) {
  return JSON.stringify(["pending" in source ? null : source.name, source.path]);
}

type SelectionProps = {
  hostId: string; repos: Repository[]; reposError?: string | null; busy: boolean;
  choices: RepoChoice[]; setChoices: Dispatch<SetStateAction<RepoChoice[]>>;
  adding: boolean; setAdding: (value: boolean) => void;
};

export function RepositoryPicker({ hostId, repos, reposError, busy, choices, setChoices, adding, setAdding }: SelectionProps) {
  const { t } = useLocale();
  const [search, setSearch] = useState("");
  const cache = useQueryClient();
  const selected = new Map(choices.map((choice) => [keyFor(choice.source), choice]));
  const staged = new Set(choices.filter((choice) => "pending" in choice.source).map((choice) => choice.source.path));
  const listed = new Map(repos.filter((repo) => !staged.has(repo.path)).map(({ name, path }) => [keyFor({ name, path }), { name, path }]));
  const options = new Map<string, RepoSource>(listed);
  for (const choice of choices) options.set(keyFor(choice.source), choice.source);

  function check(source: RepoSource) {
    const key = keyFor(source);
    setChoices((previous) => {
      if (previous.some((choice) => keyFor(choice.source) === key)) return previous;
      const existing = previous.find((choice) => choice.source.path === source.path);
      if (existing) return previous.map((choice) => choice === existing ? { source, branch: choice.branch, valid: false } : choice);
      return [...previous, { source, branch: "", valid: false }];
    });
  }

  function change(source: RepoSource, before: string, branch: string | null, valid: boolean) {
    const key = keyFor(source);
    setChoices((previous) => {
      const choice = previous.find((entry) => keyFor(entry.source) === key);
      if (!choice || choice.branch !== before || (choice.branch === branch && choice.valid === valid)) return previous;
      if (branch === null) return previous.filter((entry) => entry !== choice);
      return previous.map((entry) => entry === choice ? { source, branch, valid } : entry);
    });
  }

  async function add(source: RepoSource) {
    if (!("pending" in source)) {
      await cache.invalidateQueries({ queryKey: ["zootree", "board-query", hostId] });
    }
    check(source);
    setSearch("");
    setAdding(false);
  }

  const matches = (name: string, path: string) => `${name}\n${path}`.toLowerCase().includes(search.trim().toLowerCase());
  const rows = [...options].map(([key, source]) => {
    const pending = "pending" in source;
    const registered = pending ? repos.find((repo) => repo.path === source.path) : undefined;
    const name = registered?.name ?? source.name ?? directoryName(source.path);
    const missing = !pending && !listed.has(key) && !reposError;
    return { key, source, name, pending: pending && !registered, missing, hidden: !missing && !matches(name, source.path) };
  });

  return <View style={{ gap: tokens.space.sm }}>
    <Row style={{ justifyContent: "space-between" }}>
      <Label bold>{t("repo.fields")}</Label>
      <Button label={t("repo.add")} icon="Plus" small disabled={busy || adding} onPress={() => setAdding(true)} />
    </Row>
    <Label muted variant="small">{t("repo.branchHint")}</Label>
    {adding && <AddRepository hostId={hostId} onAdd={add} onClose={() => setAdding(false)} />}
    {reposError && <Note danger>{reposError}</Note>}
    {rows.length > 0 && <>
      <Field label={t("repo.search")} value={search} onChange={setSearch} />
      <Label muted variant="small">{t("repo.selected", { selected: choices.length, total: rows.length })}</Label>
      <View>
        {rows.map(({ key, source, name, pending, missing, hidden }) => <RepoPicker key={key} source={source} name={name}
          hostId={hostId} selected={selected.get(key)} pending={pending} missing={missing} hidden={hidden}
          select={() => check(source)} update={(before, branch, valid) => change(source, before, branch, valid)} />)}
      </View>
      {rows.every((row) => row.hidden) && <Label muted>{t("repo.noMatchesKeep")}</Label>}
    </>}
  </View>;
}

function AddRepository({ hostId, onAdd, onClose }: { hostId: string; onAdd: (source: RepoSource) => Promise<void>; onClose: () => void }) {
  const { t, render } = useLocale();
  const inspect = useRpc(inspectRepoRpc);
  const input = useRepositoryInput();
  const path = input.path.trim();
  const request = useMutation({
    mutationFn: async () => {
      const result = await inspect({ path, name: input.value?.name });
      if ("error" in result) throw new MessageError(result.error);
      if (result.registered) return { name: result.registered.name, path: result.path };
      if (!input.value) throw new MessageError(msg("repo.invalidName"));
      return { ...input.value, path: result.path, pending: true as const };
    },
    onSuccess: onAdd,
  });

  const failure = request.error ? errorMessage(request.error) : null;
  const inspectionError = typeof failure === "object" && failure?.key === "repo.invalidName" ? null : failure;
  useLogMessage(hostId, "client-repo-inspect", path, msg("repo.inspectFailed"), inspectionError, request.status);
  return <View style={{ gap: tokens.space.sm }}>
    <RepositoryFields input={input} busy={request.isPending} />
    {inspectionError && <Note danger>{render(inspectionError)}</Note>}
    <Row>
      <Button label={t("repo.cancelAdd")} disabled={request.isPending} onPress={onClose} />
      <Button label={t("repo.addToSelection")} icon="Check" disabled={request.isPending || !path} onPress={() => request.mutate()} />
    </Row>
  </View>;
}

function RepoPicker({ source, name, hostId, selected, select, update, pending, missing, hidden }: {
  source: RepoSource; name: string; hostId: string; selected?: RepoChoice; select: () => void;
  update: (before: string, branch: string | null, valid: boolean) => void; pending: boolean; missing: boolean; hidden: boolean;
}) {
  const { t, render } = useLocale();
  const getBranches = useRpc(branchesRpc);
  const c = useColors(), ui = useUi();
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<boolean>();
  const [focused, setFocused] = useState<string | null>(null);
  const focusStyle = (id: string): ViewStyle => ui.platform === "web" ? {
    cursor: "pointer", outlineStyle: "solid", outlineColor: c.foregroundMuted, outlineWidth: focused === id ? 1 : 0, outlineOffset: 2,
  } : {};
  const { data, error, isPending, isFetching, refetch, status } = useQuery({
    queryKey: ["zootree", "branches", hostId, "pending" in source ? null : source.name, source.path],
    queryFn: () => getBranches("pending" in source ? { path: source.path } : { name: source.name }),
    enabled: !!selected && !missing, staleTime: 0, refetchOnWindowFocus: false,
  });
  const fetchError = error?.message ?? data?.error;
  useLogMessage(hostId, "client-branches", source.path, msg("repo.branchesFailed"), fetchError, status);
  useEffect(() => {
    if (!selected) return;
    if (missing || fetchError || isFetching) {
      if (selected.valid) update(selected.branch, selected.branch, false);
    } else if (!isFetching && data) {
      const branch = selected.branch || data.currentBranch || "";
      const valid = data.branches.includes(branch);
      if (branch !== selected.branch || valid !== selected.valid) update(selected.branch, branch, valid);
    }
  }, [selected, missing, fetchError, isFetching, data, update]);

  const branch = selected?.branch ?? "";
  const branchMissing = !!branch && !isFetching && !!data && !fetchError && !data.branches.includes(branch);
  const showBranches = expanded ?? (!!selected && !branch);
  const matches = data?.branches.filter((item) => item.toLowerCase().includes(search.toLowerCase())) ?? [];
  return <View testID={`zootree-repo-${name}`} accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
    style={{ display: hidden ? "none" : "flex", gap: tokens.space.sm, paddingVertical: tokens.space.sm, borderBottomWidth: .5, borderColor: c.border }}>
    <Row style={{ flexWrap: "nowrap", gap: tokens.space.sm }}>
      <Pressable accessibilityRole="checkbox" accessibilityLabel={name} accessibilityState={{ checked: !!selected }} aria-checked={!!selected}
        onFocus={() => setFocused("repo")} onBlur={() => setFocused(null)}
        onPress={() => { if (selected) update(selected.branch, null, false); else select(); setExpanded(undefined); setSearch(""); }}
        style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: ui.touch ? tokens.control.touch : 36, flexDirection: "row", alignItems: "center", gap: tokens.space.sm,
          paddingHorizontal: tokens.space.xs, borderRadius: tokens.radius.control, backgroundColor: pressed ? c.surface1 : "transparent", ...focusStyle("repo") })}>
        <Glyph name={selected ? "SquareCheck" : "Square"} color={selected ? c.accent : c.foregroundMuted} size={20} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Label lines={1}>{name}{pending ? t("repo.pending") : ""}</Label><Label muted mono variant="small" lines={1}>{source.path}</Label>
        </View>
      </Pressable>
      {selected && !missing && <Pressable accessibilityRole="button" accessibilityLabel={branch ? `${name} · ${branch}` : t("repo.selectBranchFor", { repo: name })}
        accessibilityState={{ expanded: showBranches }} onPress={() => setExpanded(!showBranches)}
        onFocus={() => setFocused("branch")} onBlur={() => setFocused(null)}
        style={({ pressed }) => ({ flexShrink: 1, maxWidth: "55%", minWidth: 0, minHeight: ui.touch ? tokens.control.touch : 36, paddingHorizontal: tokens.space.sm,
          flexDirection: "row", alignItems: "center", gap: 6, borderWidth: .5, borderColor: c.border, borderRadius: tokens.radius.control,
          backgroundColor: pressed ? c.surface1 : "transparent", ...focusStyle("branch") })}>
        <Glyph name="GitBranch" muted size={14} /><Label variant="small" mono lines={1}>{branch || t("repo.selectBranch")}</Label><Glyph name={showBranches ? "ChevronUp" : "ChevronDown"} muted size={14} />
      </Pressable>}
    </Row>
    {selected && (missing ? <Label danger>{t("repo.registrationMissing", { repo: name, branch })}</Label> : <>
      {isPending && <Label muted>{t("repo.loadingBranches")}</Label>}
      {fetchError && <Row>
        <Label danger>{render(fetchError)}</Label>
        <Button label={t("repo.retryBranches")} onPress={() => void refetch()} />
      </Row>}
      {branchMissing && <Label danger>{t("repo.branchMissing", { branch })}</Label>}
      {data && !fetchError && <>
        {!data.currentBranch && !branch && <Label muted variant="small">{t("repo.detachedHead")}</Label>}
        {showBranches && <>
          {data.currentBranch && <Label muted variant="small">{t("repo.currentBranch", { branch: data.currentBranch })}</Label>}
          <Field label={t("repo.searchBranches", { repo: name })} value={search} onChange={setSearch} />
          <ScrollView style={{ maxHeight: 220 }} nestedScrollEnabled keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 2 }}>
            {matches.slice(0, 24).map((item) => <Pressable key={item} accessibilityRole="button" accessibilityLabel={`${name} → ${item}`}
              accessibilityState={{ selected: item === branch }} onPress={() => { update(branch, item, true); setExpanded(false); }}
              onFocus={() => setFocused(`option:${item}`)} onBlur={() => setFocused(null)}
              style={({ pressed }) => ({ minHeight: ui.touch ? tokens.control.touch : 32, paddingHorizontal: tokens.space.sm, paddingVertical: 6, flexDirection: "row", alignItems: "center", gap: 6,
                borderRadius: tokens.radius.control, backgroundColor: pressed || item === branch ? c.surface1 : "transparent", ...focusStyle(`option:${item}`) })}>
              <View style={{ width: 16 }}>{item === branch && <Glyph name="Check" color={c.accent} size={14} />}</View>
              <Label mono variant="small" lines={1}>{item}</Label>
            </Pressable>)}
          </ScrollView>
          {!matches.length && <Label muted>{t("repo.noBranches")}</Label>}
          {matches.length > 24 && <Label muted>{t("repo.searchBranchHint")}</Label>}
        </>}
      </>}
    </>)}
  </View>;
}
