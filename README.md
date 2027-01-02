# BaaSGuard Action

[![Join Discord](https://img.shields.io/discord/1242773130137833493?label=Discord&style=for-the-badge)](https://www.cerberauth.com/community)
[![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/cerberauth/baasguard-action/ci.yml?branch=main&label=core%20build&style=for-the-badge)](https://github.com/cerberauth/baasguard-action/actions/workflows/ci.yml)
![Latest version](https://img.shields.io/github/v/release/cerberauth/baasguard?sort=semver&style=for-the-badge)
[![Github Repo Stars](https://img.shields.io/github/stars/cerberauth/baasguard?style=for-the-badge)](https://github.com/cerberauth/baasguard)
![License](https://img.shields.io/github/license/cerberauth/baasguard-action?style=for-the-badge)

GitHub Action to install and run
[BaaSGuard](https://github.com/cerberauth/baasguard) — the black-box DAST
scanner that finds security misconfigurations in Firebase backends: Firestore,
Realtime Database, Authentication, Cloud Storage, Cloud Functions, Remote
Config, Hosting and App Check.

## Usage

```yaml
steps:
  - name: Scan the Firebase project
    uses: cerberauth/baasguard-action@v1
    with:
      command: scan
      args: >
        --project-id ${{ vars.FIREBASE_PROJECT_ID }} --api-key ${{
        vars.FIREBASE_API_KEY }} --app-id ${{ vars.FIREBASE_APP_ID }}
```

### Security gate

`scan` is a security gate: the step fails when a vulnerability's CVSS score
reaches `severity-threshold` (`1` by default, so any non-informational finding),
and passes otherwise. The step also fails if baasguard cannot complete the scan.
Raise the threshold to block only on severe findings:

```yaml
- uses: cerberauth/baasguard-action@v1
  with:
    command: scan
    args: --project-id ${{ vars.FIREBASE_PROJECT_ID }}
    severity-threshold: 7 # High and Critical only
```

## Inputs

| Input                | Description                                                                                                                                                                                                                    | Required | Default        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | -------------- |
| `version`            | Version of baasguard to install (e.g. `v0.1.0`). Use `latest` to always install the newest.                                                                                                                                    | No       | `latest`       |
| `command`            | baasguard command to run, e.g. `scan`. If omitted, baasguard is only installed and added to `PATH`. For `scan`, the step fails when a vulnerability reaches `severity-threshold`; other commands fail when they exit non-zero. | No       |                |
| `args`               | Arguments and flags to pass to the baasguard command.                                                                                                                                                                          | No       |                |
| `severity-threshold` | For `scan`, the CVSS score at or above which a vulnerability fails the step. Informational checks never fail it. Ignored if `args` sets `--severity-threshold`.                                                                | No       | `1`            |
| `comment`            | For pull request runs of `scan`, post/update a PR comment listing the vulnerabilities found. Requires the token to have `pull-requests: write` permission.                                                                     | No       | `true`         |
| `scan-id`            | Keeps a separate PR comment per scan when several scans run on the same pull request.                                                                                                                                          | No       |                |
| `output-format`      | For `scan`, write the full report to a file in `json`, `yaml`, `jsonl`, `sarif`, `markdown`, `html`, `junit`, `gitlab` or `terminal`. Path is exposed as the `report-path` output.                                             | No       |                |
| `output-path`        | File path for `output-format`. Defaults to a generated path under `RUNNER_TEMP`.                                                                                                                                               | No       |                |
| `report-url`         | For `scan`, HTTP endpoint to POST the full report to.                                                                                                                                                                          | No       |                |
| `report-format`      | Format for `report-url`: `json`, `yaml`, `jsonl`, `sarif`, `markdown`, `html`.                                                                                                                                                 | No       |                |
| `report-headers`     | Extra HTTP headers for `report-url`, one `Key: Value` (or `Key=Value`) pair per line.                                                                                                                                          | No       |                |
| `min-confidence`     | For `scan`, least confidence of the findings which fail the step and show in the terminal: `tentative`, `firm` or `confirmed`. Empty keeps the tool default.                                                                   | No       |                |
| `show-all-findings`  | For `scan`, show every check on the terminal, not just vulnerable ones. Files and `report-url` always get every check, with checks that are not vulnerable marked `mitigated`.                                                 | No       | `false`        |
| `no-color`           | Disable ANSI colors in terminal output.                                                                                                                                                                                        | No       | `false`        |
| `quiet`              | Suppress terminal display of the report.                                                                                                                                                                                       | No       | `false`        |
| `telemetry`          | Send anonymized usage data. Set to `false` to opt out.                                                                                                                                                                         | No       | `true`         |
| `token`              | GitHub token used to fetch the baasguard release and post the PR comment.                                                                                                                                                      | No       | `github.token` |

From the baasguard release which adds `--min-confidence`, `tentative` findings
no longer fail the step by default. Set `min-confidence: tentative` to fail on
them.

## Outputs

| Output           | Description                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `output`         | Stdout from the baasguard command (only set when `command` is provided).                  |
| `report-path`    | Path to the full report file, when `output-format`/`output-path` was set (or via `args`). |
| `baasguard-path` | Directory where the baasguard binary is located.                                          |

See the
[`scan` reference](https://github.com/cerberauth/baasguard/blob/main/docs/en/reference/cli/scan.mdx)
for every flag you can pass in `args`: target identifiers, identities (`--anon`,
`--id-token`, `--account`), `--aggressive` and the backend host overrides.

## Examples

### Comment scan results on a pull request

When the workflow is triggered by a pull request, the action posts (or updates,
on subsequent pushes) a PR comment listing the vulnerabilities found, with their
severity and a link, and full details in a collapsed section. The comment is
posted before the step fails, so it is there when the gate blocks the pull
request. This requires the token to have `pull-requests: write` permission;
without it, the step logs a warning instead.

The comment is built from a JSON report, so it is skipped (with a warning) when
`output-format` or a passed-through `--output` asks for another format. Use
`scan-id` to keep one comment per scan when several run on the same pull
request, e.g. one per Firebase project.

```yaml
on: pull_request

permissions:
  contents: read
  pull-requests: write

jobs:
  firebase-scan:
    runs-on: ubuntu-latest
    steps:
      - uses: cerberauth/baasguard-action@v1
        with:
          command: scan
          args: >
            --project-id ${{ vars.FIREBASE_PROJECT_ID }} --api-key ${{
            vars.FIREBASE_API_KEY }} --hosting-url https://${{
            vars.FIREBASE_PROJECT_ID }}.web.app
```

Set `comment: false` to disable this behavior.

### Authenticated checks

```yaml
- uses: cerberauth/baasguard-action@v1
  with:
    command: scan
    args: >
      --project-id ${{ vars.FIREBASE_PROJECT_ID }} --api-key ${{
      vars.FIREBASE_API_KEY }} --anon --id-token ${{ secrets.TEST_USER_A }}
      --id-token ${{ secrets.TEST_USER_B }}
```

### Upload a SARIF report to code scanning

```yaml
- uses: cerberauth/baasguard-action@v1
  id: baasguard
  with:
    command: scan
    args: --project-id ${{ vars.FIREBASE_PROJECT_ID }}
    output-format: sarif

# The scan step fails when a vulnerability is found: upload the report anyway.
- uses: github/codeql-action/upload-sarif@v4
  if: ${{ always() && steps.baasguard.outputs.report-path != '' }}
  with:
    sarif_file: ${{ steps.baasguard.outputs.report-path }}
```

### Send the report to an external endpoint

```yaml
- uses: cerberauth/baasguard-action@v1
  with:
    command: scan
    args: --project-id ${{ vars.FIREBASE_PROJECT_ID }}
    report-url: https://reports.example.com/ingest
    report-format: json
    report-headers: |
      Authorization: Bearer ${{ secrets.REPORTS_TOKEN }}
```

### Pin a specific version

```yaml
- uses: cerberauth/baasguard-action@v1
  with:
    version: v0.1.0
    command: scan
    args: --project-id ${{ vars.FIREBASE_PROJECT_ID }}
```

## Disclaimer

Only scan Firebase projects you own or have explicit written permission to test.
Scans send live requests, write canary data (deleted afterwards) and, with
`--allow-account-creation`, create test accounts. Prefer a staging project or
the Firebase Emulator Suite.

## Telemetry

BaaSGuard collects fully anonymized usage data to help improve the tool. This
data is not shared with third parties. You can opt-out of telemetry by setting
the `telemetry` option to `false`.

## License

This repository is licensed under the
[MIT License](https://github.com/cerberauth/baasguard-action/blob/main/LICENSE)
@ [CerberAuth](https://www.cerberauth.com/).
