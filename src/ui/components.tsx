import { ComponentChildren, createContext, Fragment, h } from "preact";
import { useContext, useRef, useState } from "preact/hooks";

import { Icon, type IconName } from "./icons";
import { Logo } from "./logo";
import { designers, mentor, mentorFirstName } from '../team/roster'
import { findDesigner, initials } from "../team/team";

// Figma "🧩 Alfred Components" panosundaki yerel bileşenlerin kod karşılıkları.

export function HomeHeader(props: {
  onRefresh: () => void;
  refreshing?: boolean;
  onNotifications: () => void;
  notificationCount: number;
  /** Sistem kütüphanelerinde güncelleme bekliyor: zilin yanında noktalı ikon, tıklanınca Bildirimler */
  /** Dosyadaki açık (çözülmemiş, Düzeltildi yazılmamış) yorum sayısı: varsa noktalı yorum ikonu, tıklanınca Açık Yorumlar ekranı */
  openComments: number;
  onComments: () => void;
  /** Açılış taraması bitti ve uyarı var: zilin altında bir kez "buraya da uğra" popover'ı */
  nudge?: "shown" | "leaving" | null;
  onDismissNudge?: () => void;
}) {
  const count = props.notificationCount;
  return (
    <div class="header">
      <div class="logo">
        <Logo />
      </div>
      {/* Açık yorumlar: yokken soluk, varken normal renk + lime nokta. */}
      <button
        class={`icon-button icon-button--update${props.openComments > 0 ? ' is-active' : ''}`}
        onClick={props.onComments}
        title={props.openComments > 0 ? `${props.openComments} açık yorum` : 'Açık yorum yok'}
        aria-label={props.openComments > 0 ? `${props.openComments} açık yorum` : 'Açık yorum yok'}
      >
        <Icon name="comment" />
        {props.openComments > 0 && <span class="dot" />}
      </button>
      <span class="bell-wrap">
        <button
          class={`icon-button${props.nudge ? " icon-button--nudged" : ""}`}
          onClick={props.onNotifications}
          title={count > 0 ? `Bildirimler · ${count} uyarı` : "Bildirimler"}
          aria-label="Bildirimler"
        >
          <Icon name="bell" />
          {count > 0 && <span class="badge">{count}</span>}
        </button>
        {props.nudge && count > 0 && (
          <div
            class={`nudge${props.nudge === "leaving" ? " nudge--leaving" : ""}`}
            role="status"
          >
            <button class="nudge__body" onClick={props.onNotifications}>
              <span class="t-body-strong">
                Hey, buraya da uğra <span class="nudge__wave">👋🏻</span>
              </span>
              <span class="t-caption subtle">
                Bu dosyada {count} uyarı var.
              </span>
            </button>
            <button
              class="nudge__close"
              onClick={props.onDismissNudge}
              aria-label="Kapat"
            >
              <Icon name="close" />
            </button>
          </div>
        )}
      </span>
      <button
        class={`icon-button icon-button--refresh${props.refreshing ? " is-spinning" : ""}`}
        onClick={props.onRefresh}
        title="Yenile"
        aria-label="Yenile"
        aria-busy={props.refreshing}
      >
        <Icon name="refresh" />
      </button>
    </div>
  );
}

/**
 * Araç ekranlarında geri bildirim ikonu (src/ui.tsx yalnızca araç ekranlarını sarar). Değer null ise ikon yok:
 * ana ekran, Bildirimler, Kullanım, gelen kutusu.
 */
export const FeedbackContext = createContext<(() => void) | null>(null);

export function DetailHeader(props: {
  title: string;
  onBack: () => void;
  onRefresh?: () => void;
  refreshDisabled?: boolean;
  /** Başlığın sağında duran kısa bilgi (ör. XoX'te oyuncunun skoru). */
  end?: ComponentChildren;
}) {
  const onFeedback = useContext(FeedbackContext);
  return (
    <div class="header">
      <button class="icon-button" onClick={props.onBack} aria-label="Geri">
        <Icon name="chevron-left" />
      </button>
      <span class="t-heading header__title">{props.title}</span>
      {props.end}
      {props.onRefresh && (
        <button
          class="icon-button"
          onClick={props.onRefresh}
          disabled={props.refreshDisabled}
          title="Yeniden tara"
          aria-label="Yeniden tara"
        >
          <Icon name="refresh" />
        </button>
      )}
      {onFeedback && (
        <button class="icon-button" onClick={onFeedback} title="Geri bildirim gönder" aria-label="Geri bildirim gönder">
          <Icon name="megaphone" />
        </button>
      )}
    </div>
  );
}

export function SectionTitle({
  title,
  meta,
  action,
  metaFirst,
  end,
}: {
  title: string;
  meta?: string;
  /** Başlığın sağında küçük bağlantı (ör. Tümünü seç) */
  action?: { label: string; onClick: () => void; disabled?: boolean };
  /** Sayı başlığın hemen yanında (solda) durur, sağ uç aksiyona kalır. */
  metaFirst?: boolean;
  /** Sağ uçta serbest öğe (ör. admin Kullanım ikonu) */
  end?: ComponentChildren;
}) {
  return (
    <div class="section-title">
      <span class="section-title__start">
        <span class="t-overline">{title}</span>
        {metaFirst && meta && <span class="t-caption">{meta}</span>}
      </span>
      <span class="section-title__end">
        {!metaFirst && meta && <span class="t-caption">{meta}</span>}
        {action && (
          <button class="select-link t-caption" onClick={action.onClick} disabled={action.disabled}>
            {action.label}
          </button>
        )}
        {end}
      </span>
    </div>
  );
}

const NOTICE_ICON: Record<"info" | "success" | "error", IconName> = {
  info: "info",
  success: "check-circle",
  error: "warning",
};

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "success" | "error";
  children: ComponentChildren;
}) {
  return (
    <div class={`notice notice--${tone}`}>
      <span class="notice__icon">
        <Icon name={NOTICE_ICON[tone]} />
      </span>
      <div class="t-body">{children}</div>
    </div>
  );
}

/**
 * Yumuşak aç/kapa: içerik yüksekliği 0'a iner ve solar, açılınca geri gelir. Kapalıyken DOM'da kalır
 * (kapanış animasyonu oynayabilsin diye) ama tıklanamaz ve sekmeyle odaklanamaz.
 * `space`: üst kaptaki gap. Kapalı öğe o boşluğu da geri alır, satırlar arasında delik kalmaz.
 */
export function Collapse(props: {
  open: boolean;
  space: string;
  children: ComponentChildren;
}) {
  return (
    <div
      class={`collapse${props.open ? " collapse--open" : ""}`}
      style={{ marginTop: `calc(-1 * ${props.space})` }}
      aria-hidden={!props.open}
      {...(props.open ? {} : { inert: true })}
    >
      <div class="collapse__clip">
        <div style={{ paddingTop: props.space }}>{props.children}</div>
      </div>
    </div>
  );
}

/**
 * Ana ekrandaki araç kartı: ikon, sağ üstte
 * sayaç ya da "Yakında", altta ad ve kısa açıklama.
 */
export function ToolTile(props: {
  icon: IconName;
  title: string;
  description: string;
  count?: string;
  soon?: boolean;
  /** Şirket ayarında eksik olan şey: kart açılmaz, açıklama yerine bu yazar. */
  setup?: string | null;
  beta?: boolean;
  onClick?: () => void;
}) {
  const setup = props.setup ?? null;
  const off = props.soon === true || setup !== null;
  return (
    <button
      class={`tool-tile${off ? " tool-tile--soon" : ""}`}
      disabled={off}
      onClick={off ? undefined : props.onClick}
    >
      <span class="tool-tile__top">
        <span class="tool-tile__icon">
          <Icon name={props.icon} />
        </span>
        {off ? (
          <span class="pill pill--muted">{props.soon ? "Yakında" : "Kurulum gerekli"}</span>
        ) : (
          <span class="tool-tile__badges">
            {props.count && <span class="pill">{props.count}</span>}
            {props.beta && <span class="pill pill--muted">Beta</span>}
          </span>
        )}
      </span>
      <span class="tool-tile__text">
        <span class="t-body-strong tool-tile__title">{props.title}</span>
        <span class="t-caption subtle tool-tile__description">{props.soon ? props.description : (setup ?? props.description)}</span>
      </span>
    </button>
  );
}

export function Segment<T extends string>(props: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div class="segment" role="tablist">
      {props.options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === props.value}
          class={`segment__item t-body${o.value === props.value ? " segment__item--selected" : ""}`}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      class={`checkbox${checked ? " checkbox--checked" : ""}`}
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
    >
      {checked && <Icon name="check" size={14} />}
    </button>
  );
}

/**
 * Bulgu satırı. `onCheck` ve `onFix` yoksa yalnızca bildirilir: onay kutusu ve yeni değer çizilmez (ör. Lorem ipsum).
 * Eski/yeni değerlerde boşluklar korunur (çift boşluk bulgusu görünsün).
 */
export function FindingRow(props: {
  title: string;
  oldValue: string;
  newValue: string | null;
  location: string;
  checked: boolean;
  onCheck?: (v: boolean) => void;
  onLocate: () => void;
  /** Yalnızca bu satırı düzeltir (Seç'in yanında). Onay kutusu olmasa da (İkinci göz) Düzelt ve yeni değer görünür. */
  onFix?: () => void;
  fixDisabled?: boolean;
  /** Karşılığı olmayan değeri kaldırır (0'a çeker): Düzelt'in yerinde; `onCheck` verilirse toplu seçime de girer. */
  onRemove?: () => void;
  /** Yok sayılanı geri alır (yeniden bulgu olur): Seç'in solunda. */
  onUnignore?: () => void;
  /** Kelimeyi yok sayar (marka, terim): Düzelt'in solunda. */
  onIgnore?: () => void;
  /** Tek düzeltme yapıldı: satır yerinde yeşile döner. */
  fixed?: boolean;
  /** Kelime yok sayıldı: satır yerinde ne olduğunu söyler, sonra kapanır. */
  ignored?: boolean;
  /** Karşılaştırmanın altında kısa not (ör. "Eşleşen token yok") */
  note?: string;
  /** Eski değerin rengi (varsayılan kırmızı; Min-Max'ta sorun olmayan satır yeşil). */
  oldTone?: "error" | "success";
  /** Grup kartı: kaç yerde tekrar ettiği, başlığın yanında soluk etiket. */
  count?: number;
  /** Notun altında serbest içerik (grup kartında "Tek tek gör" ve satırlar). */
  extra?: ComponentChildren;
  /** Grup satırında Düzelt yerine "Hepsini düzelt" gibi açık etiket. */
  fixLabel?: string;
  removeLabel?: string;
  /** İkinci göz (yapay zekâ) önerisi: başlığın önünde küçük lime göz, kenar hafif lime. */
  ai?: boolean;
}) {
  const fixable = props.onCheck !== undefined;
  return (
    <div class={`finding-row${props.ai ? " finding-row--ai" : ""}${props.fixed ? " finding-row--fixed" : ""}${props.ignored ? " finding-row--ignored" : ""}`}>
      {fixable && (
        <Checkbox
          checked={props.checked}
          onChange={props.onCheck as (v: boolean) => void}
          label={props.title}
        />
      )}
      <div class="finding-row__text">
        <div class="row-head">
          <span class="row-title">
            {props.ai && (
              <span class="row-title__ai" aria-label="İkinci göz">
                <Icon name="eye" size={16} />
              </span>
            )}
            <span class="t-body-strong">{props.title}</span>
            {props.count !== undefined && <span class="pill pill--muted">{props.count} yerde</span>}
          </span>
          {props.fixed ? (
            <span class="fixed-tag t-caption">
              <Icon name="check" size={14} /> Düzeltildi
            </span>
          ) : props.ignored ? (
            <span class="ignored-tag t-caption">
              <Icon name="check" size={14} /> Yok sayıldı
            </span>
          ) : (
          <span class="row-actions">
            {props.onIgnore !== undefined && (
              <button class="select-link t-caption" onClick={props.onIgnore} disabled={props.fixDisabled}>
                Yoksay
              </button>
            )}
            {props.onFix !== undefined && (
              <button class="select-link t-caption" onClick={props.onFix} disabled={props.fixDisabled}>
                {props.fixLabel ?? "Düzelt"}
              </button>
            )}
            {props.onUnignore !== undefined && (
              <button class="select-link t-caption" onClick={props.onUnignore} disabled={props.fixDisabled}>
                Geri al
              </button>
            )}
            {props.onRemove !== undefined && (
              <button class="select-link t-caption" onClick={props.onRemove} disabled={props.fixDisabled}>
                {props.removeLabel ?? "Kaldır"}
              </button>
            )}
            <SelectLink location={props.location} onClick={props.onLocate} />
          </span>
          )}
        </div>
        <span class="finding-row__compare t-body-strong">
          <span class={`${props.oldTone === "success" ? "fg-success" : "fg-error"} keep-space`}>{props.oldValue}</span>
          {(fixable || props.onFix !== undefined) && !props.ignored && (
            <Fragment>
              <span class="subtler">
                <Icon name="arrow-right" size={14} />
              </span>
              <span class="fg-success keep-space">{props.newValue ?? "—"}</span>
            </Fragment>
          )}
        </span>
        {props.note !== undefined && !props.fixed && !props.ignored && (
          <span class="t-caption subtler">{props.note}</span>
        )}
        {props.extra}
        {props.ignored && (
          <span class="ignored-note t-caption">Bu kelime artık ekipte kimseye, hiçbir dosyada uyarı vermeyecek.</span>
        )}
      </div>
    </div>
  );
}

/** Katmanı kanvasta seçer. Konum (Section › Ekran) yalnızca ipucu olarak durur, satırı uzatmaz. */
/**
 * Kişi: ekipteyse gömülü avatar (findDesigner), değilse Figma'nın verdiği profil görseli (img), o da yoksa baş harfler.
 * Dosya kartı (oluşturan) ve Açık yorumlar (yazar) kullanır.
 */
export function Avatar(props: { name: string; img?: string | null; size?: "sm" | "md" | "lg" }) {
  const designer = findDesigner(designers(), props.name);
  const cls = `person__avatar person__avatar--${props.size ?? "sm"}`;
  const remote = props.img !== undefined && props.img !== null && props.img !== "" ? props.img : null;
  // Figma'nın profil görseli izinli alan adında değilse ya da adres ölmüşse kırık ikon yerine baş harfler.
  const [broken, setBroken] = useState<string | null>(null);
  const src = designer?.avatar ?? (remote !== null && broken !== remote ? remote : null);
  return src !== null ? (
    <img class={cls} src={src} alt="" title={props.name} onError={() => setBroken(src)} />
  ) : (
    <span class={`${cls} person__avatar--initials`} title={props.name}>{initials(props.name)}</span>
  );
}

/**
 * Gösterilecek veri yokken boş durum kartı (1.11.7). Ortada: kişi seçiliyse onun avatarı (kesikli halka + rozet),
 * değilse ikon; altında kısa başlık ve tek cümle. compact: yatay, küçük ikon (ikincil bölümler, ör. XoX).
 */
export function EmptyState(props: { title: string; text: string; person?: string | null; icon: IconName; badge?: IconName; compact?: boolean }) {
  const person = props.person ?? null;
  return (
    <div class={`card empty-state${props.compact ? " empty-state--compact" : ""}`}>
      <span class="empty-state__media">
        {person !== null ? (
          <span class="empty-state__ring">
            <Avatar name={person} size="lg" />
          </span>
        ) : (
          <span class="empty-state__icon">
            <Icon name={props.icon} size={props.compact ? 18 : 24} />
          </span>
        )}
        {props.badge !== undefined && !props.compact && (
          <span class="empty-state__badge">
            <Icon name={props.badge} size={12} />
          </span>
        )}
      </span>
      <span class="empty-state__text">
        <span class="t-body-strong">{props.title}</span>
        <span class="t-body subtle">{props.text}</span>
      </span>
    </div>
  );
}

export function Person(props: { name: string; img?: string | null; size?: "sm" | "md" }) {
  return (
    <span class="person">
      <Avatar {...props} />
      <span class="t-body-strong">{props.name}</span>
    </span>
  );
}

export function SelectLink(props: { location: string; onClick: () => void }) {
  return (
    <button
      class="select-link t-caption"
      onClick={props.onClick}
      title={props.location}
    >
      Seç
    </button>
  );
}

export function Button(props: {
  kind?: "primary" | "secondary" | "ghost";
  disabled?: boolean;
  onClick?: () => void;
  title?: string;
  children: ComponentChildren;
}) {
  return (
    <button
      class={`button button--${props.kind ?? "primary"}`}
      disabled={props.disabled}
      onClick={props.onClick}
      title={props.title}
    >
      {props.children}
    </button>
  );
}

/**
 * Uzun taramada "çalışıyor" hissi: nabız atan ikon, canlı ilerleme metni, kayan çubuk ve parıldayan
 * satır iskeletleri. Metin "Aşama · ayrıntı" biçimindeyse ayrıntı alt satıra iner.
 */
export function ScanProgress({ text }: { text: string }) {
  const [stage, ...rest] = text.split(" · ");
  const detail = rest.join(" · ");
  return (
    <div class="scan-progress" role="status" aria-live="polite">
      <div class="scan-progress__card">
        <div class="scan-progress__head">
          <span class="scan-progress__icon">
            <Icon name="scan" />
          </span>
          <div class="scan-progress__text">
            <span class="t-body-strong">{stage}</span>
            {detail !== "" && <span class="t-caption scan-progress__detail">{detail}</span>}
          </div>
        </div>
        <span class="progress-bar">
          <span class="progress-bar__fill progress-bar__fill--busy" />
        </span>
      </div>
      {[0, 1, 2].map((i) => (
        <div class="scan-skeleton" key={i} style={{ animationDelay: `${i * 160}ms` }}>
          <span class="scan-skeleton__line scan-skeleton__line--title" />
          <span class="scan-skeleton__line" />
        </div>
      ))}
    </div>
  );
}

/**
 * Rehber karakterden konuşma baloncuğu. `line`: şirket ayarındaki cümlenin anahtarı (team.json `mentor.lines`);
 * `message`: doğrudan metin. Rehber tanımlı değilse ya da cümle yoksa hiçbir şey çizmez.
 */
export function MentorBubble(props: { line?: string; message?: string }) {
  const who = mentor();
  const message = props.message ?? (props.line !== undefined ? who?.lines[props.line] : undefined);
  if (who === null || message === undefined || message === "") return null;
  return (
    <div class="mentor">
      {who.avatar !== "" ? (
        <img class="mentor__avatar" src={who.avatar} alt={who.name} />
      ) : (
        <span class="mentor__avatar mentor__avatar--initials t-caption">{initials(who.name)}</span>
      )}
      <div class="mentor__bubble">
        <span class="t-caption subtler">{mentorFirstName()}</span>
        <span class="t-body">{message}</span>
      </div>
    </div>
  );
}

/**
 * Detay ekranının alt bölgesi: yalnızca yapılacak bir iş varken görünür.
 * "Ana ekrana dön" dolgusu kaldırıldı (geri okuyla aynı işi yapıyordu). Kapanırken son içerik
 * ekranda kalır, böylece düğme yazısı kayarken "0 katmanı sil"e dönmez.
 */
export function Footer(props: { open: boolean; children: ComponentChildren }) {
  const last = useRef<ComponentChildren>(null);
  if (props.open) last.current = props.children;
  return (
    <div
      class={`footer-wrap${props.open ? " footer-wrap--open" : ""}`}
      aria-hidden={!props.open}
      {...(props.open ? {} : { inert: true })}
    >
      <div class="footer-wrap__clip">
        <div class="footer">{props.open ? props.children : last.current}</div>
      </div>
    </div>
  );
}

/** Tek seçimli pill grubu; seçili olana yeniden basınca seçim kalkar. */
export function Chips(props: { options: { value: string; label: string; image?: string }[]; value: string | null; onChange: (v: string | null) => void }) {
  return (
    <div class="chips">
      {props.options.map((o) => (
        <button
          key={o.value}
          class={`chip${o.image !== undefined ? " chip--image" : ""}${o.value === props.value ? " chip--selected" : ""}`}
          aria-pressed={o.value === props.value}
          onClick={() => props.onChange(o.value === props.value ? null : o.value)}
        >
          {o.image !== undefined && <img class="chip-image" src={o.image} alt="" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
