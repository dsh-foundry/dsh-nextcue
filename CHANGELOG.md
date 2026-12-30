# Changelog

## Unreleased

- Publish the same stable archive under a versioned filename and a fixed filename for DSH Market. Check both downloads and their checksums.
- Record the published package version and channel in the manifest on each new release tag.
- Accept Harness versions from the declared minimum, including later RC and alpha builds. Select the Cordis remote service name exposed by each host.
- Check the same package across multiple Harness versions before publication and test newly released hosts daily.

## 0.1.1

### Changed

- Use dsh-nextcue consistently in the plugin catalog, settings, sidebar, prompts and documentation. Existing preferences and local history are preserved.
- Publish verified previews automatically from develop. A maintainer can promote an accepted preview with a single release request.
- Check one archive on Windows, macOS and Linux and include checksums and verification links in release notes.

## 0.1.0

### Added

- Draft the next message in DeepSeek Harness using the current session model.
- Insert a suggestion with Tab, edit it before sending, or dismiss it with Esc.
- Inspect prediction traces, token usage and suggestion history.
- Install the same verified package on Windows, macOS and Linux.

## 0.1.0-beta.3

- Distribute one DeepSeek Harness plugin archive for Windows, macOS and Linux. Each platform checks the same SHA-256 digest, installs the archive offline and runs the plugin tests.
- Add installation instructions for the GitHub release assets in English and Chinese.
