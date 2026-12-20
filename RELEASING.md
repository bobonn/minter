# Releasing

## Which version

Versions follow [semver](https://semver.org): `MAJOR.MINOR.PATCH`.

| Since the last release                                      | `bump`  | Example       |
| ----------------------------------------------------------- | ------- | ------------- |
| Fixes only                                                  | `patch` | 0.2.0 → 0.2.1 |
| New commands, options or schema keywords; old configs work  | `minor` | 0.2.1 → 0.3.0 |
| Something that worked before now fails or behaves otherwise | `major` | 0.3.0 → 1.0.0 |

## How to release

1. Merge everything for the release into `master`.
2. Start the **Release** workflow on `master`, with a `bump` or a `version`:
   - GitHub: **Actions** → **Release** → **Run workflow**, branch `master`;
   - `gh workflow run release.yml --ref master -f bump=patch`, or `-f version=1.0.0`;
   - `gh api -X POST repos/bobonn/minter/actions/workflows/release.yml/dispatches -f ref=master -f 'inputs[bump]=patch'`,
     or `-f 'inputs[version]=1.0.0'`.
3. Approve the publish: on the run's page, **Review deployments** → `npm` → **Approve and deploy**.
4. Wait for the run to finish green: the **Actions** tab, `gh run list --workflow release.yml`, or
   `gh api 'repos/bobonn/minter/actions/workflows/release.yml/runs?per_page=1'`.
   If a job after `version` fails or is rejected, re-run the failed jobs of that run:
   - GitHub: on the run's page, **Re-run jobs** → **Re-run failed jobs**;
   - `gh run rerun <run-id> --failed`;
   - `gh api -X POST repos/bobonn/minter/actions/runs/<run-id>/rerun-failed-jobs`.
5. Pull `master`: the run adds a `Release x.y.z` commit to it.
