# Versioning

NextCue follows [Semantic Versioning (SemVer)](https://semver.org/), using `MAJOR.MINOR.PATCH` with optional beta prereleases. Versioning starts at `0.1.0`.

- **MAJOR**: Breaking changes to stable public interfaces.
- **MINOR**: New features and significant improvements.
- **PATCH**: Bug fixes and minor improvements.
- **Beta**: Optional previews, e.g. `0.2.0-beta.1`.

During the `0.x` development phase, interfaces may change. Breaking changes must be documented in the [changelog](CHANGELOG.md).

## Release branches

The default branch is `develop`. Start topic branches there and target it with [pull requests](CONTRIBUTING.md). Change the version only when preparing a release.

| Release | Branch | Git tag | `package.json` version | npm `publishConfig.tag` |
| --- | --- | --- | --- | --- |
| Beta | `develop` | `v0.2.0-beta.1` | `0.2.0-beta.1` | `next` |
| Stable | `main` | `v0.2.0` | `0.2.0` | `latest` |

1. On `develop`, prepare the version, npm tag and [changelog](CHANGELOG.md). To preview a build, tag the tested tip of `develop`. Increment the beta number for each new preview.
2. For stable releases, set the final version and `latest` on `develop`. Open a PR from this repository’s `develop` to `main`. Review the changes since the last preview and use **Create a merge commit**.
3. After checks pass on `main`, push its stable tag. A designated maintainer must approve the pending `production` deployment in **Actions → Release → Review deployments** before the stable build starts. Sync `main` back to `develop` without squashing. GitHub Releases, the DeepSeek Harness plugin and the optional npm publication share the same version.

DeepSeek Harness compatibility is declared independently through `engines.dsh` in `package.json`. Published versions must not be overwritten.

## Automation

- **CI** checks PRs and pushes to `develop` and `main`. PRs to `main` must come from this repository’s `develop`. Public CI tests the package on Ubuntu without uploading it. Private CI also uploads the package for cross-platform checks.
- **Release → Run workflow** rehearses the build without publishing. Leave `beta_version` empty for the checked-in version, or select `develop` and enter a preview such as `0.2.0-beta.1`. The override stays on the runner.
- **Package verification** runs on every Release build, including rehearsals. Ubuntu stages one candidate. Linux, macOS and Windows download the same artifact by ID, verify the tarball and checksum file against the build digest, then install offline and test both plugin entry points and runtime behavior. The runners never rebuild the plugin. All three must pass before GitHub or npm publication.
- A new `vX.Y.Z[-beta.N]` tag must match the package version, channel and branch tip. Private builds stop at the downloadable artifact.
- **GitHub Releases** use protected tags in the public repository. Configure `preview` with one tag rule `v*.*.*-beta.*` and `production` with one tag rule `v*.*.*`. Push the tag separately so the workflow can run before the release goes live.
- **Stable approval** is required for every stable release. In `production`, enable required reviewers, list individual maintainers with Maintain or Admin access and disable administrator bypass. The workflow checks the approval for the current run before packaging and again before publication. A missing or rejected approval blocks publication. Preview tags and manual rehearsals do not grant stable approval.
- **npm** uses the same archive. Bootstrap the package once from the verified GitHub asset using the matching npm tag. Configure trusted publishing for `release.yml` and the `npm` environment (one tag rule `v*.*.*`), then set the repository variable `NEXTCUE_NPM_PACKAGE=dsh-nextcue`. Retries verify the existing bytes and dist-tag.
