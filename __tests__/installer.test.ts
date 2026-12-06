/**
 * Unit tests for the release asset selection, src/installer.ts
 */
import { assetNames } from '../src/installer.js'

describe('installer.ts', () => {
  it.each([
    ['linux', 'x64', ['baasguard_Linux_x86_64.tar.gz']],
    ['linux', 'arm64', ['baasguard_Linux_arm64.tar.gz']],
    ['linux', 'arm', ['baasguard_Linux_armv7.tar.gz']],
    ['win32', 'x64', ['baasguard_Windows_x86_64.zip']],
    [
      'darwin',
      'arm64',
      ['baasguard_Darwin_arm64.tar.gz', 'baasguard_Darwin_all.tar.gz']
    ]
  ])('names the %s/%s archive', (platform, arch, names) => {
    expect(assetNames(arch, platform)).toEqual(names)
  })
})
