/** Vendored QRCode for JavaScript (Kazuhiko Arase), via qrcode-terminal 0.12.0. */
export default class QRCode {
  constructor(typeNumber: number, correction: number)
  addData(message: string): void
  make(): void
  getModuleCount(): number
  isDark(row: number, column: number): boolean
}
