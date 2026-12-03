// Fit Görsel: PNG sıkıştırma ayrı iş parçacığında (UPNG ~1 sn sürer, arayüz donmasın).
// scripts/png-worker.mjs bunu tek dosyaya paketler → src/ui/png-worker-code.ts (build öncesi üretilir).

import { encodePng } from '../lib/png-encode'

type Request = { id: number; rgba: Uint8ClampedArray; width: number; height: number }

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null
  postMessage: (message: unknown, transfer?: Transferable[]) => void
}

scope.onmessage = (event) => {
  const { id, rgba, width, height } = event.data
  try {
    const { bytes } = encodePng(rgba, width, height)
    scope.postMessage({ id, bytes }, [bytes.buffer])
  } catch {
    scope.postMessage({ id, bytes: null })
  }
}
