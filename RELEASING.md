# Releasing

`@bobonn/minter` is released by the **Release** workflow, from `master`. Never bump the version,
tag or run `npm publish` by hand.

## Which version

Versions follow [semver](https://semver.org): `MAJOR.MINOR.PATCH`.

| Since the last release                                       | `bump`  | Example       |
| ------------------------------------------------------------ | ------- | ------------- |
| Fixes only                                                   | `patch` | 0.2.0 → 0.2.1 |
| New commands, options or schema keywords; old configs work   | `minor` | 0.2.1 → 0.3.0 |
| Something that worked before now fails or behaves otherwise  | `major` | 0.3.0 → 1.0.0 |

Breaking: a removed or renamed command or option, a changed `--json` shape or exit code, a
`minter.yaml` that is no longer valid, files written elsewhere or in another format, a higher
minimum Node version. While the version is 0.x, a breaking change is `minor` and the rest `patch`.

A version no bump reaches, such as `1.0.0` or `1.0.0-rc.0`, goes in `version` instead of `bump`.

## How to release

1. Merge everything for the release into `master`.
2. Start the workflow on `master`, with a `bump` or a `version`:
   - GitHub: **Actions** → **Release** → **Run workflow**, branch `master`;
   - `gh workflow run release.yml --ref master -f bump=patch`, or `-f version=1.0.0`;
   - `gh api -X POST repos/bobonn/minter/actions/workflows/release.yml/dispatches -f ref=master -f 'inputs[bump]=patch'`,
     or `-f 'inputs[version]=1.0.0'`.
3. Wait for the run to finish green: the **Actions** tab, `gh run list --workflow release.yml`, or
   `gh api 'repos/bobonn/minter/actions/workflows/release.yml/runs?per_page=1'`.
4. Pull `master`: the run adds a `Release x.y.z` commit to it.

## Prereleases

`bump=preminor`, `premajor` or `prepatch` starts one (0.2.1 → 0.3.0-beta.0); `bump=prerelease`
makes the next try (0.3.0-beta.1); `preid` sets the label, `beta` by default. Testers install
`@bobonn/minter@next`. `bump=minor` then releases 0.3.0.
