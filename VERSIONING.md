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
3. After checks pass on `main`, tag its tip. Sync `main` back to `develop` without squashing. GitHub Releases, the `dsh-nextcue` npm package and the DeepSeek Harness plugin share the same version.

DeepSeek Harness compatibility is declared independently through `engines.dsh` in `package.json`. Published versions must not be overwritten.
