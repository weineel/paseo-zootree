import { msg, type Message } from "../shared/messages.ts";
import { useLocale } from "./i18n.ts";
import { useRpc } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, TextInput } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { View, type TextInput as NativeTextInput, type TextStyle } from "react-native";
import { repoManageRpc, type Board } from "../shared/rpc.ts";
import { useLogMessage } from "./board-logs.ts";
import { tokens } from "./design-system.ts";
import { Button, FormFrame, FormModal, Glyph, Label, Note, Row, useColors, useModalDismiss, useUi } from "./ui.tsx";
import { directoryName, RepositoryFields, useRepositoryInput } from "./repository-fields.tsx";

type Request = { kind: "add"; path: string; name?: string } | { kind: "remove"; name: string };
type Pending = { operationId?: string; request: Request };
type Result = { operationId?: string; repoName?: string; error?: Message };
type Feedback = { failure?: Message | null; notice?: Message | null };
type Dialog = "add" | { name: string } | null;

export function RepoSettings({ hostId, board, loading, refreshing, error, refresh }: {
  hostId: string; board?: Board; loading: boolean; refreshing: boolean; error: Error | null;
  refresh: () => Promise<unknown>;
}) {
  const { t, locale, render } = useLocale();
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
  const input = useRepositoryInput();
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInput = useRef<NativeTextInput>(null);
  const feedback = useQuery<Feedback>({ queryKey: feedbackKey, queryFn: async () => ({}), enabled: false, initialData: {}, gcTime: Infinity });
  const { failure, notice } = feedback.data;
  const setFailure = (failure: Message | null) => cache.setQueryData<Feedback>(feedbackKey, (previous) => ({ ...previous, failure }));
  const setNotice = (notice: Message | null) => cache.setQueryData<Feedback>(feedbackKey, (previous) => ({ ...previous, notice }));
  const finish = useCallback(async (request: Request, result: Result) => {
    await cache.invalidateQueries({ queryKey: ["zootree", "board", hostId] });
    cache.setQueryData(["zootree", "repo-operation", hostId], null);
    if (result.error) {
      cache.setQueryData(["zootree", "repo-feedback", hostId], { failure: result.error });
      return;
    }
    setDialog(null);
    cache.setQueryData(["zootree", "repo-feedback", hostId], {
      notice: request.kind === "add" ? msg("repo.added", { repo: result.repoName ?? request.name ?? directoryName(request.path) }) : msg("repo.removed", { repo: request.name }),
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
  useLogMessage(hostId, "client-repo-action", "request", msg("repo.operationFailed"), failure, failure ? "error" : "idle", "error", false);
  useLogMessage(hostId, "client-repo-action", "notice", msg("repo.operationCompleted"), notice, notice ? "success" : "idle", "success", false);
  useLogMessage(hostId, "client-repo-track", tracked?.operationId ?? "none", msg("repo.trackingFailed"), tracking.error?.message, tracked?.operationId ? tracking.status : "idle");
  const listingError = error?.message ?? board?.reposError ?? board?.diagnostics.error;
  const removal = typeof dialog === "object" && dialog !== null ? dialog : null;
  const removingRepo = repos.find((repo) => repo.name === removal?.name);
  const blocked = removingRepo?.blockedBy ?? [];
  const submit = (request: Request) => {
    if (busy || cache.getQueryData<Pending | null>(pendingKey)) return;
    setFailure(null); setNotice(null);
    cache.setQueryData(pendingKey, { request });
    mutation.mutate(request);
  };
  const pendingMessage = (tracked?.request ?? mutation.variables)?.kind === "remove" ? t("repo.removing") : t("repo.adding");
  const toolbarHeight = ui.touch ? Math.round(tokens.control.touch * ui.scale) + 2 : 32;
  const operationState = <>
    {busy && <Label muted>{pendingMessage}</Label>}
    {tracked && tracking.error && <View style={{ gap: 8 }}>
      <Note danger>{t("repo.unknownResult", { detail: tracking.error.message })}</Note>
      <Row><Button label={t("repo.retryTracking")} disabled={tracking.isFetching} onPress={() => void tracking.refetch()} />
        <Button label={t("repo.refresh")} disabled={refreshing} onPress={() => void refresh()} /></Row>
    </View>}
    {failure && <Note danger>{render(failure)}</Note>}
  </>;
  return <SettingsSection title={t("repo.management")}>
    <View style={{ gap: tokens.space.sm }}>
      <Row style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <Row style={{ flex: 1, minWidth: 0, maxWidth: 360, minHeight: toolbarHeight, flexWrap: "nowrap", gap: tokens.space.xs,
          paddingLeft: tokens.space.sm, paddingRight: tokens.space.xs, borderWidth: 1, borderRadius: tokens.radius.field,
          borderColor: searchFocused ? c.accent : c.border, backgroundColor: c.surface0 }}>
          <Glyph name="Search" muted />
          <TextInput ref={searchInput} accessibilityLabel={t("repo.search")} placeholder={t("repo.searchPlaceholder")} placeholderTextColor={c.foregroundMuted}
            value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
            onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
            style={{ flex: 1, minWidth: 0, alignSelf: "stretch", color: c.foreground, fontSize: Math.round(tokens.type.body[0] * ui.scale),
              paddingHorizontal: tokens.space.xs, paddingVertical: 4, ...(ui.platform === "web" ? { outlineStyle: "none" } : {}) } as TextStyle} />
          {!!search && <Button label={t("repo.clearSearch")} icon="X" iconOnly kind="plain" small onPress={() => {
            setSearch(""); searchInput.current?.focus();
          }} />}
        </Row>
        <Button label={t("repo.add")} icon="Plus" primary style={{ minHeight: toolbarHeight }} disabled={busy} onPress={() => {
          input.reset(); setFailure(null); setNotice(null); mutation.reset(); setDialog("add");
        }} />
      </Row>
      <SettingsCard testID="zootree-repository-settings-card">
        {loading && <View style={{ padding: tokens.space.md }}><Label muted>{t("repo.loading")}</Label></View>}
        {!loading && !listingError && repos.length === 0 && <View style={{ padding: tokens.space.md, gap: tokens.space.xs }}>
          <Label bold>{t("repo.empty")}</Label><Label muted>{t("repo.emptyHint")}</Label>
        </View>}
        {repos.length > 0 && visibleRepos.length === 0 && <View style={{ padding: tokens.space.md }}>
          <Label muted>{t("repo.noMatches")}</Label>
        </View>}
        {visibleRepos.map((repo) => {
          const occupied = repo.blockedBy ?? [];
          return <View key={repo.name} testID={`zootree-repo-${repo.name}`} style={{ flexDirection: "row", alignItems: "center",
            paddingLeft: tokens.space.lg, paddingRight: tokens.space.sm, paddingVertical: 6, gap: tokens.space.sm }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Label bold>{repo.name}</Label>
              <Label muted mono variant="small" selectable>{repo.path}</Label>
              {occupied.length > 0 && <Label muted variant="small">{t("repo.occupied", { tasks: locale === "zh-CN" ? occupied.map(render).join("、") : new Intl.ListFormat(locale).format(occupied.map(render)) })}</Label>}
            </View>
            <Button label={t("repo.removeNamed", { repo: repo.name })} icon="Trash2" iconOnly danger kind="plain" disabled={busy || occupied.length > 0}
              onPress={() => { setFailure(null); setNotice(null); mutation.reset(); setDialog({ name: repo.name }); }} />
          </View>;
        })}
        {listingError && <View style={{ padding: tokens.space.md, gap: tokens.space.sm }}><Label danger>{t("repo.listFailed", { detail: render(listingError) })}</Label>
          <Row><Button label={t("repo.retryList")} disabled={refreshing} onPress={() => void refresh()} /></Row></View>}
      </SettingsCard>
      {!dialog && operationState}
      {notice && <Label>{render(notice)}</Label>}
    </View>
    <FormModal title={dialog === "add" ? t("repo.add") : t("repo.removeTitle")} open={dialog !== null}
      size={dialog === "add" ? "form" : "confirmation"} dismissOnBackdrop={dialog === "add"} onRequestClose={() => setDialog(null)}>
      {dialog === "add" ? <FormFrame footer={<Button label={t("common.add")} primary icon="Plus" disabled={busy || !input.value}
        onPress={() => { if (input.value) submit({ kind: "add", ...input.value }); }} />}>
        <RepositoryFields input={input} busy={busy} />
        {operationState}
      </FormFrame> : removal && <FormFrame fitContent footer={<>
        <Button label={t("repo.keepRegistration")} disabled={busy} onPress={() => setDialog(null)} />
        <Button label={t("repo.removeRegistration")} danger disabled={busy || blocked.length > 0} onPress={() => submit({ kind: "remove", name: removal.name })} />
      </>}>
        <Label bold>{removal.name}</Label>
        <Label>{t("repo.removeHint")}</Label>
        {blocked.length > 0 && <Note danger>{t("repo.blocked", { tasks: locale === "zh-CN" ? blocked.map(render).join("、") : new Intl.ListFormat(locale).format(blocked.map(render)) })}</Note>}
        {operationState}
      </FormFrame>}
    </FormModal>
  </SettingsSection>;
}
