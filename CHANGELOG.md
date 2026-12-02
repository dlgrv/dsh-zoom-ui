# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] - 2026-12-02

### Fixed

- Package metadata: `repository.url` now points to the published repository `github.com/dlgrv/dsh-zoom-ui` instead of a stale `DC-507` path.

## [0.1.0] - 2026-12-02

### Added

- Global UI zoom for the whole interface (50%-300%, 5% steps; Cmd/Ctrl + `=` / `-` / `0`), persisted across restarts.
- Browser-style percentage pill flashed on every change, styled with the shell's design tokens and counter-scaled by the active zoom.
- Lazy overlay patching: surfaces mounting after attach receive their viewport patch via a MutationObserver.
