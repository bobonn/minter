# Releasing

`minter` is published to npm as `@bobonn/minter` by the **Release** workflow
(`.github/workflows/release.yml`). Nobody bumps versions, pushes tags or runs `npm publish` by hand:
you start the workflow and say which part of the version to raise, or which version to release.
One run

1. runs typecheck and tests on Linux and macOS, Node 22.18, 24 and 26;
2. raises the version in `package.json` and `package-lock.json`, commits `Release 0.2.1` to
   `master` and tags it `v0.2.1`;
3. builds `dist/` from that tag and publishes it to npm, with provenance while the repository is
   public (npm does not generate it for private ones);
4. creates a GitHub release whose notes list the pull requests merged since the last tag, with a
   link to the full comparison.

No npm token is stored in GitHub. npm trusts this one workflow in this one repository through OIDC
("trusted publishing"); no other workflow can publish, and a maintainer only with their own login
and two-factor code.

## Which version

Versions are `MAJOR.MINOR.PATCH` ([semver](https://semver.org)). Pick by what a user of the
previous version would notice:

| Change since the last release                                    | `bump`  | Example       |
| ---------------------------------------------------------------- | ------- | ------------- |
| Bug fixes only; nothing that worked before behaves differently   | `patch` | 0.2.0 → 0.2.1 |
| New commands, options, schema keywords; old configs still work   | `minor` | 0.2.1 → 0.3.0 |
| Something that worked before now fails or behaves differently    | `major` | 0.3.0 → 1.0.0 |

Breaking changes are: a removed or renamed command or option, a changed `--json` shape, a changed
exit code, a `minter.yaml` that used to be valid and no longer is, files written to different
places or in a different format, a higher minimum Node version.

**While the version is 0.x**, npm treats the minor as the breaking number: `^0.2.0` accepts 0.2.5
but not 0.3.0. So in 0.x a breaking change is `minor` and everything else is `patch`. Go to
`1.0.0` once the config format and the `--json` output are stable enough to promise.

**An exact version** goes in `version` instead, for what no bump reaches in one step: `1.0.0` out
of 0.x, a release candidate such as `1.0.0-rc.0`. `bump` and `preid` are then ignored. The version
must be `MAJOR.MINOR.PATCH` with an optional `-prerelease`, may start with `v`, and must be above
the current one; the run fails before the tests otherwise, since npm would happily publish a lower
version and make it `latest`.

## Cutting a release

Everything meant for the release must already be merged into `master`; the workflow releases the
commit `master` points to when it starts. Then start it in any of three ways:

- **GitHub UI:** **Actions** → **Release** → **Run workflow**, branch `master`, pick `bump`.
- **gh CLI:**
  ```
  gh workflow run release.yml --ref master -f bump=patch
  gh workflow run release.yml --ref master -f version=1.0.0
  ```
- **REST API**, for agents whose `gh` only speaks REST:
  ```
  gh api -X POST repos/bobonn/minter/actions/workflows/release.yml/dispatches \
    -f ref=master -f 'inputs[bump]=patch'
  gh api -X POST repos/bobonn/minter/actions/workflows/release.yml/dispatches \
    -f ref=master -f 'inputs[version]=1.0.0'
  ```

To follow it: the **Actions** tab, or `gh run list --workflow release.yml`, or
`gh api 'repos/bobonn/minter/actions/workflows/release.yml/runs?per_page=1'`. If the `npm`
environment requires a reviewer, the publish job waits for an approval there.

When it is green:

- `npm view @bobonn/minter version` shows the new version;
- the package page on npmjs.com shows a provenance badge linking to the run and its source commit;
- the release appears under the repository's **Releases**, where its notes can be edited;
- `master` has a new `Release x.y.z` commit — pull it before working on.

The workflow refuses to run from any branch other than `master`. Two releases never run at once:
a second one waits for the first. If someone pushes to `master` while a release is running, the
release stops before pushing anything, and is simply started again.

## Prereleases

To let people try something before it becomes the default, use the `pre*` bumps. `preid` (default
`beta`) is the label:

| `bump`       | Example                     | When                        |
| ------------ | --------------------------- | --------------------------- |
| `preminor`   | 0.2.1 → 0.3.0-beta.0        | first try of the next minor |
| `premajor`   | 0.3.0 → 1.0.0-beta.0        | first try of the next major |
| `prepatch`   | 0.2.1 → 0.2.2-beta.0        | first try of a fix          |
| `prerelease` | 0.3.0-beta.0 → 0.3.0-beta.1 | each further try            |

```
gh workflow run release.yml --ref master -f bump=preminor -f preid=beta
```

A version with a `-` is published under the `next` dist-tag and marked as a prerelease on GitHub.
`npm install @bobonn/minter` keeps installing the stable version; testers run
`npm install @bobonn/minter@next`. When it is ready, `bump=minor` turns `0.3.0-beta.1` into `0.3.0`
(`major` and `patch` work the same way), which goes out as `latest`.
