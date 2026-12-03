import { ComponentChildren, Fragment, h } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { availability, FEATURES, setupNeeded, type Availability, type Feature, type FeatureId } from "../features";
import type { FileInfo, SelectionSummary } from "../types";
import { FileCard } from "./FileCard";
import { Icon } from "./icons";
import {
  Collapse,
  HomeHeader,
  Notice,
  SectionTitle,
  ToolTile,
} from "./components";
import { mentorAvatar, mentorFirstName, mentorName } from '../team/roster'
import { findDesigner, initials } from "../team/team";

// Ana ekran: araç ızgarası; seçime uymayan araçlar gizlenir.

export function HomeScreen(props: {
  /** Kişinin araç sırası (en çok kullandığı önce); yoksa FEATURES sırası */
  toolOrder?: FeatureId[];
  summary: SelectionSummary | null;
  onOpen: (id: FeatureId) => void;
  onRefresh: () => void;
  /** Yenile'nin istediği kontroller sürüyor: ikon döner */
  refreshing: boolean;
  onNotifications: () => void;
  notificationCount: number;
  openComments: number;
  onComments: () => void;
  nudge?: "shown" | "leaving" | null;
  onDismissNudge?: () => void;
  fileInfo: FileInfo;
  onConnect: () => void;
  onUsage?: () => void;
  /** Yalnızca admin: Geri Bildirimler gelen kutusu ve görülmemiş açık kayıt sayısı */
  onFeedbackInbox?: () => void;
  feedbackUnseen?: number;
  onXox: () => void;
  /** Bu kullanıcının XoX puanı; hiç oynamadıysa ya da sıralama okunamadıysa null */
  xoxPoints: number | null;
}) {
  const s = props.summary;
  const pending = s?.pending === true;
  // Sayılar yoldayken (seçim yeni değişti) sayıya bağlı araçlar önceki hâlinde kalır, sayaçları gizlenir;
  // sayılar gelince gerekiyorsa animasyonla kapanır. Böylece satırlar bir kapanıp bir açılmaz.
  // Akışları diz sayıya bağlı değil, hafif özetle hemen doğru hesaplanır.
  const lastStates = useRef(new Map<FeatureId, Availability>());
  // Kişinin en çok kullandığı araçlar önce (açılışta bir kez hesaplanır, oturumda kıpırdamaz).
  // Hazır araçlar önce, "Yakında" olanlar sonda (ızgarada boş hücre sonda kalsın).
  const byUse = sortFeatures(props.toolOrder);
  // Kurulum bekleyen araçlar da sonda: görünür ama açılmaz, neyin eksik olduğunu yazar.
  const usable = (f: Feature) => f.ready && setupNeeded(f.id) === null;
  const ordered = [...byUse.filter(usable), ...byUse.filter((f) => !usable(f))];
  const rows = ordered.map((f) => {
    const setup = f.ready ? setupNeeded(f.id) : null;
    if (setup !== null) return { feature: f, state: { enabled: true } as Availability, setup };
    let state = availability(f.id, s);
    if (pending && f.id !== "flows" && f.id !== "tokens") {
      const prev = lastStates.current.get(f.id);
      state = prev === undefined ? { enabled: true } : { ...prev, count: undefined };
    } else {
      lastStates.current.set(f.id, state);
    }
    return { feature: f, state, setup };
  });
  const activeCount = rows.filter((r) => r.state.enabled).length;
  const anyDisabled = activeCount < rows.length;

  // Seçim kalkınca satırlar kapanırken içerik boşalmasın: son seçimin adları kapanış animasyonu boyunca kalır.
  const lastContext = useRef(s?.context ?? null);
  if (s?.context) lastContext.current = s.context;
  const shownContext = s?.context ?? lastContext.current;

  const lastSelectionMeta = useRef<string | null>(null);
  let selectionMeta = "";
  if (s !== null) {
    if (s.context === null) {
      // Sayfa burada taranmaz (büyük dosyada Figma'yı kilitler); araç açılınca taranır.
      selectionMeta = "Seçim yok · Araç açılınca tüm sayfa taranır";
    } else if (pending) {
      // Önceki seçimin sayıları soluk kalır, yenileri gelince yerini alır (metin iki kez değişmesin).
      selectionMeta = lastSelectionMeta.current ?? "Sayılıyor…";
    } else {
      const parts: string[] = [];
      if (s.productCardCount > 0)
        parts.push(`${s.productCardCount} kart`);
      parts.push(`${s.textLayerCount} metin katmanı`);
      selectionMeta = parts.join(" · ");
    }
  }
  if (s !== null && !pending) lastSelectionMeta.current = s.context === null ? null : selectionMeta;

  return (
    <div class="screen">
      <HomeHeader
        onRefresh={props.onRefresh}
        refreshing={props.refreshing}
        onNotifications={props.onNotifications}
        notificationCount={props.notificationCount}
        openComments={props.openComments}
        onComments={props.onComments}
        nudge={props.nudge}
        onDismissNudge={props.onDismissNudge}
      />
      <div class="content">
        <FileCard info={props.fileInfo} onConnect={props.onConnect} />
        <div class="card">
          {s === null ? (
            <span class="t-body subtle">Yükleniyor…</span>
          ) : (
            <div class="selection-rows">
              <SelectionRow label="Sayfa" names={[s.pageName]} />
              <Collapse open={s.context !== null} space="var(--space-sm)">
                {shownContext !== null && (
                  <div class="selection-rows selection-rows--nested">
                    <SelectionRow
                      label="Section"
                      names={shownContext.sections}
                    />
                    <SelectionRow label="Ekran" names={shownContext.screens} />
                    <SelectionRow
                      label="Bileşen"
                      names={shownContext.components}
                    />
                    <SelectionRow
                      label="Ana bileşen"
                      names={shownContext.mainComponents}
                    />
                    <SelectionRow label="Katman" names={shownContext.layers} />
                  </div>
                )}
              </Collapse>
            </div>
          )}
          {selectionMeta && (
            <span class={`t-caption subtle selection-meta${pending ? " is-pending" : ""}`}>{selectionMeta}</span>
          )}
        </div>

        <Collapse open={anyDisabled} space="var(--space-xl)">
          <Notice>
            Seçimine uymayan araçlar gizlendi. Hepsini görmek ve tüm sayfayı
            taramak için seçimi kaldır.
          </Notice>
        </Collapse>

        <div class="section">
          <SectionTitle
            title={`Araç Kutusu (${anyDisabled ? `${activeCount} / ${rows.length}` : rows.length} Araç)`}
            end={
              (props.onUsage || props.onFeedbackInbox) && (
              <Fragment>
                {props.onFeedbackInbox && (
                  <button
                    class="icon-button icon-button--inline"
                    onClick={props.onFeedbackInbox}
                    title={props.feedbackUnseen ? `Geri Bildirimler · ${props.feedbackUnseen} yeni` : "Geri Bildirimler"}
                    aria-label="Geri Bildirimler"
                  >
                    <Icon name="inbox" />
                    {props.feedbackUnseen ? <span class="badge">{props.feedbackUnseen}</span> : null}
                  </button>
                )}
                {props.onUsage && (
                  <button class="icon-button icon-button--inline" onClick={props.onUsage} title="Kullanım" aria-label="Kullanım">
                    <Icon name="chart" />
                  </button>
                )}
              </Fragment>
              )
            }
          />
          {/* Seçime uymayan araç gizlenir, kalanlar kayarak yer değiştirir. */}
          <ToolGrid
            items={rows.map(({ feature, state, setup }) => ({
              key: feature.id,
              visible: state.enabled,
              node: (
                <ToolTile
                  icon={feature.icon}
                  title={feature.title}
                  description={feature.description}
                  count={state.count}
                  soon={!feature.ready}
                  setup={setup}
                  beta={feature.beta}
                  onClick={() => props.onOpen(feature.id)}
                />
              ),
            }))}
          />
        </div>

        {/* Araç değil, oyun: ızgaranın altında tek kart, seçimden bağımsız. */}
        <button class="xox-entry" onClick={props.onXox}>
          <MentorAvatar />
          <span class="xox-entry__text">
            <span class="t-body-strong">XoX’ta {mentorFirstName()} ile kapış</span>
            <span class="t-caption subtle">Üçünü dizen kazanır.</span>
          </span>
          {props.xoxPoints !== null && <span class="pill">{props.xoxPoints} puan</span>}
        </button>
      </div>
    </div>
  );
}

function MentorAvatar() {
  const avatar = mentorAvatar();
  return avatar !== null ? (
    <img class="mentor__avatar" src={avatar} alt="" />
  ) : (
    <span class="mentor__avatar mentor__avatar--initials t-caption">{initials(mentorName())}</span>
  );
}

/** Uzun listelerde ilk 5 ad gösterilir, gerisi "+N daha" olur. Adlar kesilmez, satıra sığmazsa alta kayar. */
const MAX_NAMES = 5;

function SelectionRow(props: { label: string; names: string[] }) {
  const { names } = props;
  if (names.length === 0) return null;
  const shown = names.slice(0, MAX_NAMES);
  const rest = names.length - shown.length;
  return (
    <div class="selection-row">
      <span class="t-caption subtler selection-label">
        {props.label}
        {names.length > 1 && ` · ${names.length}`}
      </span>
      <div class="selection-names">
        {shown.map((name, i) => (
          <span key={i} class="t-body-strong">
            {name}
          </span>
        ))}
        {rest > 0 && <span class="t-caption subtle">+{rest} daha</span>}
      </div>
    </div>
  );
}

const LEAVE_MS = 180;
const MOVE_MS = 420;

/**
 * İkili araç ızgarası. Gizlenen kart önce solar (LEAVE_MS), sonra ızgaradan çıkar; kalan kartlar yeni
 * yerlerine kayar (FLIP). Geri gelen kart hafifçe büyüyerek belirir. reduced-motion'da animasyon yok.
 */
/** FEATURES'ı (raftakiler hariç) verilen kimlik sırasına dizer; listede olmayan (yeni eklenmiş) araç varsayılan yerine göre sonda. */
function sortFeatures(order: FeatureId[] | undefined): typeof FEATURES {
  const shown = FEATURES.filter((f) => !f.shelved);
  if (!order || order.length === 0) return shown;
  const pos = new Map(order.map((id, i) => [id, i]));
  return shown.map((f, i) => ({ f, i, p: pos.get(f.id) ?? order.length + i }))
    .sort((a, b) => a.p - b.p)
    .map((x) => x.f);
}

function ToolGrid(props: {
  items: { key: string; visible: boolean; node: ComponentChildren }[];
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [, force] = useState(0);
  const leaving = useRef<Set<string>>(new Set());
  const prevVisible = useRef<Set<string> | null>(null);
  const prevRects = useRef<Map<string, DOMRect>>(new Map());
  const timers = useRef<Map<string, number>>(new Map());

  // Gizlenen kart aynı render'da solmaya başlar (DOM'da kalır), LEAVE_MS sonra çıkar.
  const visible = new Set(props.items.filter((i) => i.visible).map((i) => i.key));
  if (prevVisible.current !== null) {
    prevVisible.current.forEach((k) => {
      if (!visible.has(k)) leaving.current.add(k);
    });
  }
  visible.forEach((k) => leaving.current.delete(k));
  prevVisible.current = visible;

  useEffect(() => {
    Array.from(timers.current.entries()).forEach(([k, t]) => {
      if (leaving.current.has(k)) return;
      window.clearTimeout(t);
      timers.current.delete(k);
    });
    leaving.current.forEach((k) => {
      if (timers.current.has(k)) return;
      timers.current.set(
        k,
        window.setTimeout(() => {
          timers.current.delete(k);
          leaving.current.delete(k);
          force((n) => n + 1);
        }, LEAVE_MS),
      );
    });
  });

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const shown = props.items.filter((i) => i.visible || leaving.current.has(i.key));
  const order = shown.map((i) => i.key).join(",");

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (grid === null) return;
    const slots = Array.from(grid.children) as HTMLElement[];
    const rects = new Map<string, DOMRect>();
    for (const el of slots) rects.set(el.dataset.key ?? "", el.getBoundingClientRect());
    const first = prevRects.current.size === 0;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!first && !reduced) {
      for (const el of slots) {
        const key = el.dataset.key ?? "";
        const before = prevRects.current.get(key);
        const after = rects.get(key);
        if (after === undefined) continue;
        if (before === undefined) {
          el.animate(
            [
              { opacity: 0, transform: "scale(0.96)" },
              { opacity: 1, transform: "scale(1)" },
            ],
            { duration: 240, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
          );
          continue;
        }
        const dx = before.left - after.left;
        const dy = before.top - after.top;
        if (dx === 0 && dy === 0) continue;
        el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
          { duration: MOVE_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
        );
      }
    }
    prevRects.current = rects;
  }, [order]);

  return (
    <div class="tool-grid" ref={gridRef}>
      {shown.map((i) => (
        <div
          key={i.key}
          data-key={i.key}
          class={`tool-slot${i.visible ? "" : " tool-slot--leaving"}`}
          {...(i.visible ? {} : { inert: true })}
        >
          {i.node}
        </div>
      ))}
    </div>
  );
}
