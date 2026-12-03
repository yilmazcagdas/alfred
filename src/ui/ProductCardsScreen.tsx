import { emit, on } from '@create-figma-plugin/utilities'
import { Fragment, h } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'

import { config } from '../config'
import { CONTEXT_KINDS, FAKE_KIND_TITLES, type FakeKind } from '../lib/fake-data'
import { categoriesOf, formatPrice, productPool, type Product } from '../lib/products'
import type {
  CardDescribedHandler,
  CardFillResult,
  CardsFilledHandler,
  CardsResultHandler,
  CardsScanResult,
  DescribeCardHandler,
  FakeApplyResult,
  FakeResultHandler,
  FakeScanResult,
  FakeTextField,
  FillCardsHandler,
  FocusNodeHandler,
  LoadProductsHandler,
  ProductsLoaded,
  ProductsLoadedHandler,
  ScanCardsHandler,
  ScanFakeHandler,
  ScopeChangedHandler,
  SelectCleanupHandler
} from '../types'
import { Button, Checkbox, Chips, DetailHeader, Footer, Notice, ScanProgress, SectionTitle, SelectLink } from './components'
import { Icon } from './icons'

// Veri Giriş Uzmanı: seçimdeki ürün kartları (şirketin kendi verisi ve kart eşlemesiyle) ve diğer alanlar
// (ad, telefon, adres, sipariş no, yer tutucular, boş görseller; dış veri gerekmez). Hepsi tek ⌘Z.

const LINES_PER_GROUP = 8

export function ProductCardsScreen({ onBack }: { onBack: () => void }) {
  const cardsReady = config().cards.length > 0 && config().data.source !== null
  const [data, setData] = useState<ProductsLoaded | null>(null)
  const [cards, setCards] = useState<CardsScanResult | null>(null)
  const [fake, setFake] = useState<FakeScanResult | null>(null)
  const [category, setCategory] = useState<string | null>(null)
  const [seed, setSeed] = useState(() => Date.now())
  const [fakeSeed, setFakeSeed] = useState(1)
  const [scopeTick, setScopeTick] = useState(0)
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set())
  const [filling, setFilling] = useState(false)
  const fillingRef = useRef(false)
  fillingRef.current = filling
  const [filled, setFilled] = useState<CardFillResult[] | null>(null)
  const [fieldsDone, setFieldsDone] = useState<FakeApplyResult | null>(null)
  const [described, setDescribed] = useState<{ text: string; name: string } | { error: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const picksRef = useRef(new Map<string, Product>())
  const labelsRef = useRef(new Map<string, string>())
  const contentRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  const products = data?.products ?? []
  const scanCards = () => emit<ScanCardsHandler>('SCAN_CARDS')

  useEffect(() => {
    const offProducts = on<ProductsLoadedHandler>('PRODUCTS_LOADED', setData)
    const offCards = on<CardsResultHandler>('CARDS_RESULT', setCards)
    const offFake = on<FakeResultHandler>('FAKE_RESULT', setFake)
    const offDescribed = on<CardDescribedHandler>('CARD_DESCRIBED', (r) => {
      setDescribed(r)
      setCopied(false)
    })
    const offFilled = on<CardsFilledHandler>('CARDS_FILLED', (result, fields) => {
      setFilled(result)
      setFieldsDone(fields)
      setFilling(false)
      setUnchecked(new Set())
      setSeed(Date.now())
      contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      scanCards()
      setScopeTick((t) => t + 1)
    })
    // Seçim değişince yeniden tara; seçim kalkınca "alan seç" der (her şey yalnızca seçimden bulunur).
    let timer: number | undefined
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', () => {
      if (fillingRef.current) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        setFilled(null)
        setFieldsDone(null)
        setDescribed(null)
        setUnchecked(new Set())
        scanCards()
        setScopeTick((t) => t + 1)
      }, 150)
    })
    emit<LoadProductsHandler>('LOAD_PRODUCTS', false)
    scanCards()
    return () => {
      offProducts()
      offCards()
      offFake()
      offDescribed()
      offFilled()
      offScope()
      window.clearTimeout(timer)
    }
  }, [])

  // Diğer alanlar ürün verisine (mağaza, ürün adı, görsel) bakar: veri gelince, seçim, kategori ya da tohum değişince.
  useEffect(() => {
    if (data === null) return
    emit<ScanFakeHandler>('SCAN_FAKE', fakeSeed, category, products)
  }, [data, category, fakeSeed, scopeTick])

  const categories = useMemo(() => categoriesOf(products), [data])
  const pool = useMemo(() => productPool(products, category, seed), [data, category, seed])
  const cardList = cards?.cards ?? []
  const fillCardsToo = cardList.length > 0 && pool.length > 0

  const texts = fake?.texts ?? []
  const images = fake?.images ?? []
  const fieldCount = texts.length + images.length
  const selectedTexts = texts.filter((f) => !unchecked.has(f.id))
  const selectedImages = images.filter((f) => !unchecked.has(f.id))
  const selectedFields = selectedTexts.length + selectedImages.length
  const setGroup = (ids: string[], checked: boolean) => {
    const next = new Set(unchecked)
    for (const id of ids) {
      if (checked) next.delete(id)
      else next.add(id)
    }
    setUnchecked(next)
  }
  const selectMany = (ids: string[]) => emit<SelectCleanupHandler>('SELECT_CLEANUP', ids)

  const fill = () => {
    const list = fillCardsToo ? cardList : []
    const picks = list.map((c, i) => ({ cardId: c.id, product: pool[i % pool.length] }))
    picksRef.current = new Map(picks.map((p) => [p.cardId, p.product]))
    labelsRef.current = new Map([
      ...selectedTexts.map((f) => [f.nodeId, FAKE_KIND_TITLES[f.kind]] as const),
      ...selectedImages.map((f) => [f.nodeId, 'Görsel'] as const)
    ])
    setFilled(null)
    setFieldsDone(null)
    setFilling(true)
    emit<FillCardsHandler>(
      'FILL_CARDS',
      picks,
      selectedTexts.map((f) => f.edit),
      selectedImages.map((f) => ({ nodeId: f.nodeId, url: f.url, hideChildren: f.hideChildren })),
      selectedTexts.filter((f) => CONTEXT_KINDS.has(f.kind)).map((f) => ({ nodeId: f.nodeId, kind: f.kind }))
    )
  }

  const copy = () => {
    const el = areaRef.current
    if (el === null) return
    // Plugin penceresinde navigator.clipboard engelli olabiliyor; eski yol güvenilir.
    el.select()
    document.execCommand('copy')
    el.setSelectionRange(0, 0)
    el.blur()
    setCopied(true)
  }

  const loading = cards === null || fake === null
  const inSelection = fake?.scope === 'selection'
  const nothing = !loading && cardList.length === 0 && fieldCount === 0 && cards?.unmapped == null
  const okCount = filled?.filter((c) => c.ok).length ?? 0
  const failed = filled?.filter((c) => !c.ok) ?? []
  const groups = groupFields(texts)
  const canFill = fillCardsToo || selectedFields > 0

  return (
    <div class="screen">
      <DetailHeader
        title="Veri Giriş Uzmanı"
        onBack={onBack}
        onRefresh={() => {
          setFilled(null)
          setFieldsDone(null)
          setDescribed(null)
          setData(null)
          emit<LoadProductsHandler>('LOAD_PRODUCTS', true)
          scanCards()
          setScopeTick((t) => t + 1)
        }}
        refreshDisabled={filling}
      />
      <div class="content" ref={contentRef}>
        {(okCount > 0 || (fieldsDone?.updated ?? 0) > 0) && <Notice tone="success">Dolduruldu. Geri almak için ⌘Z.</Notice>}
        {failed.length > 0 && <Notice tone="error">{failed.length} kart doldurulamadı. Nedeni aşağıda yazıyor.</Notice>}
        {fieldsDone !== null && fieldsDone.skipped.length > 0 && (
          <Notice tone="error">
            <div class="notice-lines">
              <span>{fieldsDone.skipped.length === 1 ? 'Bir alan' : `${fieldsDone.skipped.length} alan`} doldurulamadı.</span>
              {fieldsDone.skipped.map((s) => (
                <div class="notice-line" key={`${s.nodeId}:${s.reason}`}>
                  <span>
                    <strong>{labelsRef.current.get(s.nodeId) ?? s.title}</strong>: {s.reason}
                  </span>
                  <SelectLink location="Katman" onClick={() => selectMany([s.nodeId])} />
                </div>
              ))}
            </div>
          </Notice>
        )}
        {cardsReady && data?.error !== undefined && <Notice tone="error">{data.error}</Notice>}

        {loading ? (
          <ScanProgress text="Seçim okunuyor" />
        ) : (
          nothing &&
          filled === null &&
          fieldsDone === null && (
            <div class="select-hint">
              <span class="select-hint__icon">
                <Icon name="stack" size={22} />
              </span>
              <span class="t-heading">{inSelection ? 'Bu seçimde doldurulacak bir şey yok' : 'Doldurulacak alanı seç'}</span>
              <span class="t-body subtle">
                Ad, telefon, adres ve sipariş no gerçekçi veriyle; Chip Text ya da Lorem ipsum gibi yer tutucular alanın
                başlığına göre dolar.
                {cardsReady ? ' Kartlar şirketinin kendi verisiyle dolar.' : ' Kartları kendi verinle doldurmak için kurulumda veri kaynağı ve kart eşlemesi gerekir.'}
              </span>
            </div>
          )
        )}

        {cardList.length > 0 && (
          <div class="section">
            <SectionTitle title="Kartlar" meta={`${cardList.length} kart`} />
            <div class="data-panel">
              <div class="data-panel__row">
                <span class="t-caption subtle">Kategori</span>
                <span class="t-caption subtler">{data === null ? 'Yükleniyor…' : `${data.source} · ${products.length} kayıt`}</span>
              </div>
              {categories.length > 0 && <Chips options={categories.map((c) => ({ value: c, label: c }))} value={category} onChange={setCategory} />}
              {cardList.length > pool.length && pool.length > 0 && (
                <span class="t-caption subtle">
                  {cardList.length} kart, {pool.length} kayıt var. Kayıtlar baştan tekrar eder.
                </span>
              )}
            </div>
          </div>
        )}

        {cards?.unmapped != null && described === null && (
          <div class="section">
            <div class="data-group">
              <div class="data-group__head">
                <span class="t-body-strong">{cards.unmapped.name}</span>
              </div>
              <span class="t-caption subtle">
                Bu bileşen tanıtılmamış. Verinle dolacak bir kartsa Kartı tanıt’a bas, çıkan metni Alfred’i kuran yapay zekâna ver;
                kartın nasıl dolacağını o ayarlar.
              </span>
              <Button kind="secondary" onClick={() => emit<DescribeCardHandler>('DESCRIBE_CARD')}>
                Kartı tanıt
              </Button>
            </div>
          </div>
        )}

        {described !== null && (
          <div class="section">
            {'error' in described ? (
              <Notice tone="error">{described.error}</Notice>
            ) : (
              <div class="data-group">
                <div class="data-group__head">
                  <span class="t-body-strong">{described.name}</span>
                  <span class="data-group__spacer" />
                  <button type="button" class="select-link t-caption" onClick={copy}>
                    {copied ? 'Kopyalandı' : 'Kopyala'}
                  </button>
                </div>
                <span class="t-caption subtle">Kopyala, Alfred’i kuran yapay zekâna yapıştır. Eşleme bitince plugin’i kapatıp aç.</span>
                <textarea ref={areaRef} class="describe-text t-caption" readOnly rows={8} value={described.text} />
              </div>
            )}
          </div>
        )}

        {fieldCount > 0 && (
          <div class="section">
            <SectionTitle title={cardList.length > 0 ? 'Diğer alanlar' : 'Doldurulacak alanlar'} meta={String(fieldCount)} metaFirst />
            {groups.map((g) => {
              const ids = g.fields.map((f) => f.id)
              const checked = ids.every((id) => !unchecked.has(id))
              return (
                <div class={`data-group${checked ? '' : ' data-group--off'}`} key={g.kind}>
                  <div class="data-group__head">
                    <Checkbox checked={checked} onChange={(v) => setGroup(ids, v)} label={FAKE_KIND_TITLES[g.kind]} />
                    <span class="t-body-strong">{FAKE_KIND_TITLES[g.kind]}</span>
                    <span class="t-caption subtle">{g.fields.length}</span>
                    <span class="data-group__spacer" />
                    <SelectLink location={`${g.fields.length} katman`} onClick={() => selectMany(g.fields.map((f) => f.nodeId))} />
                  </div>
                  <div class="data-lines">
                    {g.fields.slice(0, LINES_PER_GROUP).map((f) => (
                      <span class="data-line t-caption" key={f.id}>
                        <span class="subtler strike keep-space">{f.before}</span>
                        <Icon name="arrow-right" size={12} />
                        <span class="keep-space">{f.after}</span>
                      </span>
                    ))}
                    {g.fields.length > LINES_PER_GROUP && <span class="t-caption subtler">+{g.fields.length - LINES_PER_GROUP} alan daha</span>}
                  </div>
                </div>
              )
            })}
            {images.length > 0 && (
              <div class={`data-group${images.every((f) => !unchecked.has(f.id)) ? '' : ' data-group--off'}`}>
                <div class="data-group__head">
                  <Checkbox checked={images.every((f) => !unchecked.has(f.id))} onChange={(v) => setGroup(images.map((f) => f.id), v)} label="Görseller" />
                  <span class="t-body-strong">Görseller</span>
                  <span class="t-caption subtle">{images.length}</span>
                  <span class="data-group__spacer" />
                  <SelectLink location={`${images.length} katman`} onClick={() => selectMany(images.map((f) => f.nodeId))} />
                </div>
                <div class="value-thumbs">
                  {images.map((f) => (
                    <img class="value-thumb" key={f.id} src={f.url} alt={f.productName} title={f.productName} loading="lazy" />
                  ))}
                </div>
                {cardList.length === 0 && categories.length > 0 && (
                  <Fragment>
                    <span class="t-caption subtle">Görseller hangi kategoriden gelsin?</span>
                    <Chips options={categories.map((c) => ({ value: c, label: c }))} value={category} onChange={setCategory} />
                  </Fragment>
                )}
              </div>
            )}
          </div>
        )}

        {filled !== null && filled.length > 0 && (
          <div class="section">
            <SectionTitle title="Doldurulanlar" meta={String(filled.length)} />
            {filled.map((c) => (
              <FilledRow key={c.cardId} result={c} product={picksRef.current.get(c.cardId)} />
            ))}
          </div>
        )}
      </div>
      <Footer open={canFill || fieldCount > 0}>
        {fieldCount > 0 && (
          <Button
            kind="secondary"
            disabled={filling}
            onClick={() => {
              setFakeSeed((s) => s + 1)
              setUnchecked(new Set())
              setFieldsDone(null)
            }}
          >
            Başka veri
          </Button>
        )}
        <Button disabled={!canFill || filling || data === null} onClick={fill}>
          {filling ? 'Dolduruluyor…' : 'Doldur'}
        </Button>
      </Footer>
    </div>
  )
}

function groupFields(fields: readonly FakeTextField[]): { kind: FakeKind; fields: FakeTextField[] }[] {
  const groups = new Map<FakeKind, FakeTextField[]>()
  for (const f of fields) groups.set(f.kind, [...(groups.get(f.kind) ?? []), f])
  return Array.from(groups.entries()).map(([kind, list]) => ({ kind, fields: list }))
}

/** Doldurulan kartın özeti: karta gelen ürün. Tıklayınca kartı kanvasta gösterir. */
function FilledRow({ result: c, product: p }: { result: CardFillResult; product: Product | undefined }) {
  return (
    <button
      class={`product-row product-row--button${c.ok ? '' : ' product-row--skipped'}`}
      onClick={() => emit<FocusNodeHandler>('FOCUS_NODE', c.cardId)}
      title="Kartı kanvasta göster"
    >
      {p !== undefined && p.image !== '' ? <img class="product-row__thumb" src={p.image} alt="" loading="lazy" /> : <span class="product-row__thumb" />}
      <div class="product-row__text">
        <span class="t-body-strong">{c.productName}</span>
        {p !== undefined && p.seller !== '' && <span class="t-caption subtle">{p.seller}</span>}
        {c.issues.map((issue, i) => (
          <span key={i} class={`t-caption ${c.ok ? 'subtle' : 'fg-error'}`}>
            {issue}
          </span>
        ))}
      </div>
      {p !== undefined && p.price !== null && (
        <div class="product-row__price">
          {p.oldPrice !== null && <span class="t-caption subtler strike">{formatPrice(p.oldPrice)}</span>}
          <span class="t-body-strong">{formatPrice(p.price)}</span>
        </div>
      )}
    </button>
  )
}
