'use strict'

const assert = require('assert')
const fs = require('fs')
const path = require('path')
const helper = require('./test-helper')
const { signatureAlgorithmHashFromCertificate } = require('../../lib/crypto/cert-signatures')

const suite = new helper.Suite()
const test = suite.test.bind(suite)

const encodeLength = (len) => {
  if (len < 0x80) return Buffer.from([len])
  if (len <= 0xff) return Buffer.from([0x81, len])
  if (len <= 0xffff) return Buffer.from([0x82, (len >> 8) & 0xff, len & 0xff])
  return Buffer.from([0x83, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff])
}

const asn1 = (tag, content) => {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content)
  return Buffer.concat([Buffer.from([tag]), encodeLength(buf.length), buf])
}

const asn1Seq = (...parts) => asn1(0x30, Buffer.concat(parts))
const asn1OID = (bodyBytes) => asn1(0x06, bodyBytes)

// Wraps a signatureAlgorithm SEQUENCE inside a minimal X.509 Certificate SEQUENCE
const makeCertWithSigAlg = (sigAlgSeq) => {
  const tbsCert = asn1Seq(Buffer.from([0x05, 0x00]))
  return asn1Seq(tbsCert, sigAlgSeq)
}

const makeCertWithOIDBytes = (oidBodyBytes) => makeCertWithSigAlg(asn1Seq(asn1OID(oidBodyBytes)))

// RSASSA-PSS OID: 1.2.840.113549.1.1.10
const rsassaPssOID = asn1OID([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0a])

const makePssCertWithHashOIDBytes = (hashOIDBodyBytes) => {
  const hashAlg = asn1Seq(asn1OID(hashOIDBodyBytes))
  const pssParams = asn1Seq(asn1(0xa0, hashAlg))
  return makeCertWithSigAlg(asn1Seq(rsassaPssOID, pssParams))
}

test('parses real test server certificate', function () {
  const cert = Buffer.from(
    fs.readFileSync(path.join(__dirname, '..', 'tls', 'test-server.crt'), 'utf8').replace(/-----[^-]+-----|\s/g, ''),
    'base64'
  )
  assert.strictEqual(signatureAlgorithmHashFromCertificate(cert), 'SHA-256')
})

test('parses known signature and RSASSA-PSS hash OIDs', function () {
  // 1.2.840.113549.1.1.11 (sha256WithRSAEncryption)
  const sha256Rsa = makeCertWithOIDBytes([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b])
  assert.strictEqual(signatureAlgorithmHashFromCertificate(sha256Rsa), 'SHA-256')

  // RSASSA-PSS with 2.16.840.1.101.3.4.2.3 (SHA-512)
  const pssSha512 = makePssCertWithHashOIDBytes([0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x03])
  assert.strictEqual(signatureAlgorithmHashFromCertificate(pssSha512), 'SHA-512')

  // RSASSA-PSS with no [0] hashAlgorithm parameter defaults to SHA-1
  const pssDefault = makeCertWithSigAlg(asn1Seq(rsassaPssOID, asn1Seq(Buffer.from([0x05, 0x00]))))
  assert.strictEqual(signatureAlgorithmHashFromCertificate(pssDefault), 'SHA-1')

  // RSASSA-PSS with empty RSASSA-PSS-params SEQUENCE (30 00) defaults to SHA-1
  const pssEmpty = makeCertWithSigAlg(asn1Seq(rsassaPssOID, asn1Seq(Buffer.alloc(0))))
  assert.strictEqual(signatureAlgorithmHashFromCertificate(pssEmpty), 'SHA-1')
})

test('rejects unsupported and obsolete signature OIDs with x509Error', function () {
  // 1.2.840.113549.1.1.2 (md2WithRSAEncryption)
  const md2Rsa = makeCertWithOIDBytes([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x02])
  assert.throws(() => signatureAlgorithmHashFromCertificate(md2Rsa), /obsolete algorithms/)

  // 1.3.101.112 (Ed25519)
  const ed25519 = makeCertWithOIDBytes([0x2b, 0x65, 0x70])
  assert.throws(() => signatureAlgorithmHashFromCertificate(ed25519), /Ed25519/)

  // RSASSA-PSS with 1.2.840.113549.2.2 (MD2)
  const pssMd2 = makePssCertWithHashOIDBytes([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x02, 0x02])
  assert.throws(() => signatureAlgorithmHashFromCertificate(pssMd2), /RSASSA-PSS.*obsolete algorithms/)
})

test('rejects indefinite and >3-byte ASN.1 lengths', function () {
  // Indefinite length (0x80) on outer SEQUENCE
  assert.throws(
    () => signatureAlgorithmHashFromCertificate(Buffer.from([0x30, 0x80])),
    /ASN1 length of 0 \(indefinite\) or >3 bytes not supported/
  )

  // 4-byte length (0x84) on outer SEQUENCE
  assert.throws(
    () => signatureAlgorithmHashFromCertificate(Buffer.from([0x30, 0x84, 0xff, 0xff, 0xff, 0xf0])),
    /ASN1 length of 0 \(indefinite\) or >3 bytes not supported/
  )
})

test('rejects zero-length OID', function () {
  const cert = makeCertWithOIDBytes([])
  assert.throws(() => signatureAlgorithmHashFromCertificate(cert), /zero-length OID/)
})

test('enforces first-byte 2.39 boundary', function () {
  // 119 = 40 * 2 + 39 -> 2.39 (accepted by parser, then rejected as unknown OID)
  const cert239 = makeCertWithOIDBytes([119])
  assert.throws(() => signatureAlgorithmHashFromCertificate(cert239), /unknown certificate signature OID 2\.39/)

  // 120 = 2.40 -> rejected
  const cert240 = makeCertWithOIDBytes([120])
  assert.throws(() => signatureAlgorithmHashFromCertificate(cert240), /first subidentifiers >2\.39 not supported/)

  // 0x80 (multi-byte first subidentifier) -> rejected
  const certMulti = makeCertWithOIDBytes([0x80, 0x01])
  assert.throws(() => signatureAlgorithmHashFromCertificate(certMulti), /first subidentifiers >2\.39 not supported/)
})

test('enforces 128-subidentifier limit', function () {
  // First byte encodes 2 subidentifiers (1.2), plus 126 single-byte subidentifiers = 128 total
  const cert128 = makeCertWithOIDBytes([0x2a, ...new Array(126).fill(0x01)])
  assert.throws(() => signatureAlgorithmHashFromCertificate(cert128), /unknown certificate signature OID 1\.2\.1\./)

  // First byte (2) + 127 single-byte subidentifiers = 129 total -> rejected
  const cert129 = makeCertWithOIDBytes([0x2a, ...new Array(127).fill(0x01)])
  assert.throws(() => signatureAlgorithmHashFromCertificate(cert129), /OID of >128 subidentifiers not supported/)
})

test('enforces 4-byte subidentifier limit and prevents 32-bit aliasing', function () {
  // Max 4-byte subidentifier: 0xff 0xff 0xff 0x7f = 2^28 - 1 = 268435455
  const cert4Bytes = makeCertWithOIDBytes([0x2a, 0xff, 0xff, 0xff, 0x7f])
  assert.throws(
    () => signatureAlgorithmHashFromCertificate(cert4Bytes),
    /unknown certificate signature OID 1\.2\.268435455/
  )

  // 5-byte subidentifier -> rejected
  const cert5Bytes = makeCertWithOIDBytes([0x2a, 0x81, 0x80, 0x80, 0x80, 0x00])
  assert.throws(() => signatureAlgorithmHashFromCertificate(cert5Bytes), /OID subidentifier of >4 bytes not supported/)

  // 5-byte subidentifier in nested RSASSA-PSS hash OID -> rejected
  const pss5Bytes = makePssCertWithHashOIDBytes([
    0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x90, 0x80, 0x80, 0x80, 0x03,
  ])
  assert.throws(() => signatureAlgorithmHashFromCertificate(pss5Bytes), /OID subidentifier of >4 bytes not supported/)
})

test('rejects non-minimal OID encoding', function () {
  // Leading 0x80 on a subidentifier (0x80 0x0b would otherwise alias 0x0b = 11)
  const certNonMinimal = makeCertWithOIDBytes([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x80, 0x0b])
  assert.throws(() => signatureAlgorithmHashFromCertificate(certNonMinimal), /non-minimal OID encoding/)
})

test('rejects truncated OID subidentifier', function () {
  // Final byte of OID has continuation bit (0x80) set
  const certTruncated = makeCertWithOIDBytes([0x2a, 0x81])
  assert.throws(() => signatureAlgorithmHashFromCertificate(certTruncated), /invalid last OID subidentifier byte/)
})
