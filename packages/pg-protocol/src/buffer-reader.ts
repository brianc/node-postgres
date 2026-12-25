export class BufferReader {
  private buffer: Buffer = Buffer.allocUnsafe(0)

  // TODO(bmc): support non-utf8 encoding?
  private encoding: BufferEncoding = 'utf-8'

  constructor(private offset: number = 0) {}

  public setBuffer(offset: number, buffer: Buffer): void {
    this.offset = offset
    this.buffer = buffer
  }

  public int16(): number {
    const o = this.offset
    const b = this.buffer
    this.offset = o + 2
    return (((b[o] << 8) | b[o + 1]) << 16) >> 16
  }

  public byte(): number {
    const result = this.buffer[this.offset]
    this.offset++
    return result
  }

  public int32(): number {
    const o = this.offset
    const b = this.buffer
    this.offset = o + 4
    return (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]
  }

  public uint32(): number {
    const o = this.offset
    const b = this.buffer
    this.offset = o + 4
    return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
  }

  public string(length: number): string {
    if (length === 0) {
      return ''
    }
    const result = this.buffer.toString(this.encoding, this.offset, this.offset + length)
    this.offset += length
    return result
  }

  public cstring(): string {
    const start = this.offset
    const end = this.buffer.indexOf(0, start)
    if (end === -1) {
      this.offset = this.buffer.length
      return this.buffer.toString(this.encoding, start)
    }
    this.offset = end + 1
    return end === start ? '' : this.buffer.toString(this.encoding, start, end)
  }

  public bytes(length: number): Buffer {
    const result = this.buffer.slice(this.offset, this.offset + length)
    this.offset += length
    return result
  }
}
