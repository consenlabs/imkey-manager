import { createRequire } from 'node:module'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parse } from 'dotenv'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const configuration = require('../../package.json').build
const packageNative = require('../../scripts/package-native.cjs')

describe('native packaging contract', () => {
  it('always targets universal macOS DMG and ZIP independently of the host architecture', () => {
    expect(configuration.mac.target).toEqual([
      { target: 'dmg', arch: ['universal'] },
      { target: 'zip', arch: ['universal'] }
    ])
    expect(configuration.mac.mergeASARs).toBe(true)
    expect(configuration.mac.files).toEqual(['out/**/*', '!node_modules/@koromix/**/*'])
    expect(configuration.win.target).toEqual([{ target: 'nsis', arch: ['ia32'] }])
  })

  it.each(['utf8', 'utf16le'] as const)(
    'packages the Windows ia32 module and an app-readable UTF-8 key.env from %s',
    async encoding => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'imkey-native-package-'))
      try {
        const binary = Buffer.alloc(128)
        binary.write('MZ')
        binary.writeUInt32LE(64, 60)
        binary.write('PE\0\0', 64)
        binary.writeUInt16LE(0x14c, 68)
        const native = path.join(root, '.local/koffi/3.3.2/win32_ia32/koffi.node')
        await mkdir(path.dirname(native), { recursive: true })
        await writeFile(native, binary)
        const appOutDir = path.join(root, 'app')
        await mkdir(appOutDir)
        const env = 'bindCode_encryptionKey="binding-test-key"\r\nOTHER="测试"\r\n'
        const source = path.join(root, 'key.env')
        const packaged = path.join(appOutDir, 'key.env')
        const original = Buffer.from(encoding === 'utf16le' ? '\uFEFF' + env : env, encoding)
        await writeFile(source, original)
        await writeFile(packaged, original)
        await packageNative({
          electronPlatformName: 'win32',
          appOutDir,
          packager: { projectDir: root }
        })
        expect(
          await readFile(path.join(appOutDir, 'resources/koffi/win32_ia32/koffi.node'))
        ).toEqual(binary)
        const bytes = await readFile(packaged)
        expect(bytes).toEqual(Buffer.from(env, 'utf8'))
        expect(parse(bytes).bindCode_encryptionKey).toBe('binding-test-key')
        expect(await readFile(source)).toEqual(original)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  )

  it('rejects a Windows package with no legacy decryption key', async () => {
    const appOutDir = await mkdtemp(path.join(os.tmpdir(), 'imkey-key-package-'))
    try {
      await writeFile(path.join(appOutDir, 'key.env'), 'bindCode_encryptionKey=\n')
      await expect(
        packageNative({
          electronPlatformName: 'win32',
          appOutDir,
          packager: { projectDir: appOutDir }
        })
      ).rejects.toThrow('Windows package key.env must define a non-empty bindCode_encryptionKey')
    } finally {
      await rm(appOutDir, { recursive: true, force: true })
    }
  })
})
