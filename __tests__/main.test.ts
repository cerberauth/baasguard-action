/**
 * Unit tests for the action's main functionality, src/main.ts
 */
import { jest } from '@jest/globals'
import type { Stats } from 'fs'
import * as core from '../__fixtures__/core.js'
import * as execModule from '../__fixtures__/exec.js'
import * as fsModule from '../__fixtures__/fs.js'
import * as githubModule from '../__fixtures__/github.js'
import * as installer from '../__fixtures__/installer.js'

jest.unstable_mockModule('@actions/core', () => core)
jest.unstable_mockModule('@actions/exec', () => execModule)
jest.unstable_mockModule('@actions/github', () => githubModule)
jest.unstable_mockModule('fs/promises', () => fsModule)
jest.unstable_mockModule('../src/installer.js', () => installer)

const { run } = await import('../src/main.js')

const INSTALL_DIR = '/opt/hostedtoolcache/baasguard/v0.1.0/x64'
const ARGS = '--project-id demo-project --api-key AIzaFake'

const REPORT = JSON.stringify({
  metadata: { total: 2, by_severity: { critical: 2 } },
  findings: [
    {
      title: 'Firestore Global Public Read',
      severity: 'critical',
      status: 'active'
    },
    {
      title: 'RTDB Root Public Read',
      severity: 'critical',
      status: 'mitigated'
    }
  ]
})

const listComments = jest.fn()
const createComment = jest.fn()
const updateComment = jest.fn()

function mockInputs(inputs: Record<string, string>) {
  core.getInput.mockImplementation(
    (name: string) => ({ version: 'latest', ...inputs })[name] ?? ''
  )
}

function mockReportWritten(written: boolean) {
  if (written) {
    fsModule.stat.mockResolvedValue({ isFile: () => true } as Stats)
  } else {
    fsModule.stat.mockRejectedValue(new Error('ENOENT'))
  }
}

function mockPullRequest(number: number) {
  githubModule.context.eventName = 'pull_request'
  githubModule.context.payload = { pull_request: { number } }
}

function baasguardArgs(): string[] {
  return execModule.exec.mock.calls[0][1] as string[]
}

function flagValue(flag: string): string | undefined {
  const args = baasguardArgs()
  const index = args.indexOf(flag)
  return index === -1 ? undefined : args[index + 1]
}

describe('main.ts', () => {
  beforeEach(() => {
    mockInputs({})
    installer.installVersion.mockResolvedValue(INSTALL_DIR)
    installer.getToken.mockReturnValue('gh-token')
    execModule.exec.mockResolvedValue(0)
    fsModule.readFile.mockResolvedValue(REPORT)
    fsModule.rm.mockResolvedValue(undefined)
    mockReportWritten(true)

    githubModule.context.eventName = 'push'
    githubModule.context.payload = {}
    listComments.mockResolvedValue({ data: [] })
    githubModule.getOctokit.mockReturnValue({
      paginate: async (
        endpoint: (params: unknown) => Promise<{ data: unknown[] }>,
        params: unknown
      ) => (await endpoint(params)).data,
      rest: { issues: { listComments, createComment, updateComment } }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)
  })

  afterEach(() => {
    jest.resetAllMocks()
  })

  it('installs baasguard and adds it to the PATH', async () => {
    await run()

    expect(installer.installVersion).toHaveBeenCalledWith('latest')
    expect(core.addPath).toHaveBeenCalledWith(INSTALL_DIR)
    expect(core.setOutput).toHaveBeenCalledWith('baasguard-path', INSTALL_DIR)
  })

  it('does not execute baasguard when command input is empty', async () => {
    await run()

    expect(execModule.exec).not.toHaveBeenCalled()
    expect(core.setOutput).not.toHaveBeenCalledWith('output', expect.anything())
  })

  it('runs a command with its args and exposes stdout', async () => {
    mockInputs({ command: 'help', args: 'scan' })
    execModule.exec.mockImplementation(async (_cmd, _args, options) => {
      options?.listeners?.stdout?.(Buffer.from('Usage: baasguard scan\n'))
      return 0
    })

    await run()

    expect(execModule.exec).toHaveBeenCalledWith(
      'baasguard',
      ['help', 'scan'],
      expect.objectContaining({ ignoreReturnCode: true })
    )
    expect(core.setOutput).toHaveBeenCalledWith(
      'output',
      'Usage: baasguard scan'
    )
    expect(core.setFailed).not.toHaveBeenCalled()
  })

  it('passes min-confidence to scan', async () => {
    mockInputs({
      command: 'scan',
      args: '--project-id demo',
      'min-confidence': 'confirmed'
    })

    await run()

    expect(flagValue('--min-confidence')).toBe('confirmed')
  })

  it('keeps the --min-confidence given in args', async () => {
    mockInputs({
      command: 'scan',
      args: '--min-confidence=tentative',
      'min-confidence': 'confirmed'
    })

    await run()

    expect(baasguardArgs()).toContain('--min-confidence=tentative')
    expect(baasguardArgs()).not.toContain('confirmed')
  })

  it('appends --sqa-opt-out when telemetry is disabled', async () => {
    mockInputs({ command: 'help', telemetry: 'false' })

    await run()

    expect(baasguardArgs()).toEqual(['help', '--sqa-opt-out'])
  })

  it('fails when a non-scan command exits non-zero', async () => {
    mockInputs({ command: 'unknown' })
    execModule.exec.mockResolvedValue(1)

    await run()

    expect(core.setFailed).toHaveBeenCalledWith(
      'baasguard unknown failed with exit code 1'
    )
  })

  it('calls setFailed when installVersion throws', async () => {
    installer.installVersion.mockRejectedValue(new Error('download failed'))

    await run()

    expect(core.setFailed).toHaveBeenCalledWith('download failed')
  })

  describe('scan as a CI gate', () => {
    beforeEach(() => {
      mockInputs({ command: 'scan', args: ARGS })
    })

    it('passes when no vulnerability reaches the threshold (exit code 0)', async () => {
      execModule.exec.mockResolvedValue(0)

      await run()

      expect(core.setFailed).not.toHaveBeenCalled()
    })

    it('fails when a vulnerability reaches the threshold (exit code 1 with a report)', async () => {
      execModule.exec.mockResolvedValue(1)
      mockReportWritten(true)

      await run()

      expect(core.setFailed).toHaveBeenCalledWith(
        'baasguard found vulnerabilities at or above the severity threshold'
      )
    })

    it('fails when baasguard errors before writing its report', async () => {
      execModule.exec.mockResolvedValue(1)
      mockReportWritten(false)

      await run()

      expect(core.setFailed).toHaveBeenCalledWith(
        'baasguard scan failed with exit code 1'
      )
    })

    it('fails on unexpected exit codes', async () => {
      execModule.exec.mockResolvedValue(2)

      await run()

      expect(core.setFailed).toHaveBeenCalledWith(
        'baasguard scan failed with exit code 2'
      )
    })

    it('passes severity-threshold to the scan', async () => {
      mockInputs({ command: 'scan', args: ARGS, 'severity-threshold': '7' })

      await run()

      expect(flagValue('--severity-threshold')).toBe('7')
    })

    it('keeps a --severity-threshold already set in args', async () => {
      mockInputs({
        command: 'scan',
        args: `${ARGS} --severity-threshold 9`,
        'severity-threshold': '7'
      })

      await run()

      expect(
        baasguardArgs().filter((a) => a === '--severity-threshold')
      ).toHaveLength(1)
      expect(flagValue('--severity-threshold')).toBe('9')
    })

    it('always asks baasguard for a JSON report file, then removes it', async () => {
      await run()

      const reportPath = flagValue('--output')
      expect(reportPath).toContain('reportx-report-')
      expect(flagValue('--output-format')).toBe('json')
      expect(fsModule.rm).toHaveBeenCalledWith(reportPath, { force: true })
      expect(core.setOutput).not.toHaveBeenCalledWith(
        'report-path',
        expect.anything()
      )
    })

    it('uses a persisted output-format report, removing a stale one first', async () => {
      mockInputs({
        command: 'scan',
        args: ARGS,
        'output-format': 'sarif',
        'output-path': './baasguard.sarif.json'
      })
      execModule.exec.mockResolvedValue(0)

      await run()

      expect(baasguardArgs().filter((a) => a === '--output')).toHaveLength(1)
      expect(flagValue('--output-format')).toBe('sarif')
      expect(fsModule.rm).toHaveBeenCalledWith('./baasguard.sarif.json', {
        force: true
      })
      expect(fsModule.rm.mock.invocationCallOrder[0]).toBeLessThan(
        execModule.exec.mock.invocationCallOrder[0]
      )
      expect(core.setOutput).toHaveBeenCalledWith(
        'report-path',
        './baasguard.sarif.json'
      )
      expect(core.setFailed).not.toHaveBeenCalled()
    })
  })

  describe('pull request comment', () => {
    beforeEach(() => {
      mockPullRequest(9)
      mockInputs({ command: 'scan', args: ARGS })
    })

    it('comments the active findings, then fails the step', async () => {
      execModule.exec.mockResolvedValue(1)

      await run()

      expect(createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          issue_number: 9,
          body: expect.stringContaining('| Firestore Global Public Read |')
        })
      )
      expect(createComment.mock.invocationCallOrder[0]).toBeLessThan(
        core.setFailed.mock.invocationCallOrder[0]
      )
    })

    it('keeps a separate comment per scan-id', async () => {
      mockInputs({ command: 'scan', args: ARGS, 'scan-id': 'staging' })

      await run()

      expect(createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringMatching(
            /^<!-- cerberauth\/baasguard\/staging -->/
          )
        })
      )
    })

    it('reuses a persisted JSON report for the comment and keeps it', async () => {
      mockInputs({
        command: 'scan',
        args: ARGS,
        'output-format': 'json',
        'output-path': './baasguard.json'
      })

      await run()

      expect(fsModule.readFile).toHaveBeenCalledWith('./baasguard.json', 'utf8')
      expect(createComment).toHaveBeenCalled()
      expect(fsModule.rm).toHaveBeenCalledTimes(1)
      expect(fsModule.rm.mock.invocationCallOrder[0]).toBeLessThan(
        execModule.exec.mock.invocationCallOrder[0]
      )
    })

    it('warns and skips the comment when the persisted report is not JSON', async () => {
      mockInputs({
        command: 'scan',
        args: ARGS,
        'output-format': 'markdown'
      })

      await run()

      expect(core.warning).toHaveBeenCalledWith(
        expect.stringContaining('needs a JSON report')
      )
      expect(createComment).not.toHaveBeenCalled()
    })

    it('does not comment when the comment input is false', async () => {
      mockInputs({ command: 'scan', args: ARGS, comment: 'false' })

      await run()

      expect(createComment).not.toHaveBeenCalled()
    })

    it('does not comment for commands without report support', async () => {
      mockInputs({ command: 'help' })

      await run()

      expect(baasguardArgs()).not.toContain('--output')
      expect(createComment).not.toHaveBeenCalled()
    })

    it('warns instead of failing when the report cannot be read', async () => {
      execModule.exec.mockResolvedValue(0)
      fsModule.readFile.mockRejectedValue(new Error('EACCES'))

      await run()

      expect(core.warning).toHaveBeenCalledWith(
        expect.stringContaining('EACCES')
      )
      expect(core.setFailed).not.toHaveBeenCalled()
    })
  })
})
