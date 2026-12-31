import {
  addPath,
  debug,
  getInput,
  info,
  setFailed,
  setOutput
} from '@actions/core'
import { exec, ExecOptions } from '@actions/exec'
import { hasFlag } from '@cerberauth/gha-reportx'

import { getToken, installVersion } from './installer.js'
import {
  prepareReport,
  publishReport,
  reportWritten,
  ScanReport
} from './report.js'

const REPORTABLE_COMMANDS = new Set(['scan'])

function parseArgs(args: string): string[] {
  if (!args.trim()) return []
  return args.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []
}

// baasguard scan exits 0 when no vulnerability reaches --severity-threshold,
// and 1 when one does or when the scan fails: a written report tells the two
// apart.
async function scanFailure(
  exitCode: number,
  report: ScanReport
): Promise<string | undefined> {
  if (exitCode === 0) {
    return undefined
  }
  if (exitCode === 1 && (await reportWritten(report))) {
    return 'baasguard found vulnerabilities at or above the severity threshold'
  }
  return `baasguard scan failed with exit code ${exitCode}`
}

export async function run(): Promise<void> {
  try {
    const version = getInput('version')
    const command = getInput('command')
    const args = getInput('args')

    info(`Setup baasguard version ${version}`)

    const installDir = await installVersion(version)
    info(`baasguard has been installed to ${installDir}`)

    addPath(installDir)
    setOutput('baasguard-path', installDir)
    info('baasguard has been added to the PATH')

    if (!command) {
      return
    }

    const commandArgs = parseArgs(args)
    const report = REPORTABLE_COMMANDS.has(command)
      ? await prepareReport(commandArgs)
      : undefined

    const threshold = getInput('severity-threshold')
    if (report && threshold && !hasFlag(commandArgs, '--severity-threshold')) {
      commandArgs.push('--severity-threshold', threshold)
    }

    const minConfidence = getInput('min-confidence')
    if (report && minConfidence && !hasFlag(commandArgs, '--min-confidence')) {
      commandArgs.push('--min-confidence', minConfidence)
    }

    const telemetry = getInput('telemetry')
    if (telemetry === 'false' || telemetry === '0') {
      commandArgs.push('--sqa-opt-out')
    }

    let output = ''
    const execOptions: ExecOptions = {
      ignoreReturnCode: true,
      listeners: {
        stdout: (data: Buffer) => {
          output += data.toString()
        }
      }
    }

    debug(`Running baasguard ${command} with args: ${args}`)
    const exitCode = await exec(
      'baasguard',
      [command, ...commandArgs],
      execOptions
    )
    setOutput('output', output.trim())

    if (!report) {
      if (exitCode !== 0) {
        setFailed(`baasguard ${command} failed with exit code ${exitCode}`)
      }
      return
    }

    const failure = await scanFailure(exitCode, report)
    await publishReport(report, getToken())
    if (failure) {
      setFailed(failure)
    }
  } catch (error) {
    if (error instanceof Error) {
      return setFailed(error.message)
    }

    setFailed('An unknown error occurred')
  }
}
