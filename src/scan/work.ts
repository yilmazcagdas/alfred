// Uzun işleri Figma'yı kilitlemeden yürütmek için.
//
// Plugin kodu Figma'nın ana iş parçacığında çalışır: senkron bir döngü sürdükçe kanvas da donar.
// Bu yüzden uzun taramalar her ~12 ms'de bir `tick()` ile Figma'ya sıra verir (setTimeout 0).
// `latestOnly()` aynı türden yeni bir iş başlayınca eskisini iptal eder: eski iş bir sonraki
// `tick()`'te `Cancelled` fırlatır ve sonucunu hiç göndermez. Böylece hızlı ardışık seçimlerde
// yalnızca sonuncusu biter.

/** Figma'ya sıra vermeden çalışılan en uzun süre (ms). 60 fps'te bir kare ≈ 16 ms. */
const BUDGET_MS = 12

export class Cancelled extends Error {
  constructor() {
    super('cancelled')
  }
}

export interface Job {
  /** Bütçe dolduysa Figma'ya sıra verir; iş iptal edildiyse `Cancelled` fırlatır. Döngülerde sık çağrılabilir, ucuzdur. */
  tick(): Promise<void>
  readonly cancelled: boolean
}

const yieldToFigma = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function createJob(isCurrent: () => boolean): Job {
  let last = Date.now()
  return {
    get cancelled() {
      return !isCurrent()
    },
    async tick() {
      if (Date.now() - last >= BUDGET_MS) {
        await yieldToFigma()
        last = Date.now()
      }
      if (!isCurrent()) throw new Cancelled()
    }
  }
}

/** İptal edilmeyen iş (ör. kullanıcının onayladığı güncelleme); yalnızca Figma'ya sıra verir. */
export function backgroundJob(): Job {
  return createJob(() => true)
}

/** Aynı türden işlerin yalnızca sonuncusu yaşar. */
export function latestOnly() {
  let generation = 0
  return {
    start(): Job {
      const mine = ++generation
      return createJob(() => mine === generation)
    },
    cancel() {
      generation++
    }
  }
}

/** İş iptal edildiyse sessizce yut, gerçek hatayı yukarı at. */
export function ignoreCancelled(error: unknown): void {
  if (!(error instanceof Cancelled)) throw error
}
