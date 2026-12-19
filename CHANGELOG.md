# Changelog

## [0.3.2](https://github.com/alvarotroya/tabspoon/compare/v0.3.1...v0.3.2) (2026-12-19)


### Bug Fixes

* **browser:** move only out-of-order tabs on :w and unit-test applyPlan ([#73](https://github.com/alvarotroya/tabspoon/issues/73)) ([1648d91](https://github.com/alvarotroya/tabspoon/commit/1648d91ccad3dc3cc7ea77783a6ccea919827981))
* **editor:** keep the buffer in step with the window and report failures clearly ([#70](https://github.com/alvarotroya/tabspoon/issues/70)) ([44c2e1a](https://github.com/alvarotroya/tabspoon/commit/44c2e1a92f137fae600562cb4c6c421ef1bfa5b2))
* popup key hints, readable theme contrast, options page sync and help polish ([#71](https://github.com/alvarotroya/tabspoon/issues/71)) ([6b8f5ec](https://github.com/alvarotroya/tabspoon/commit/6b8f5ec92b7803b9636c5f87f21f32c9fc68a2f1))
* suppress cascading errors after invalid group headers ([#67](https://github.com/alvarotroya/tabspoon/issues/67)) ([d5fcac1](https://github.com/alvarotroya/tabspoon/commit/d5fcac11c809f6ee461682b70fe1483acab6c47a))

## [0.3.1](https://github.com/alvarotroya/tabspoon/compare/v0.3.0...v0.3.1) (2026-12-18)


### Bug Fixes

* block remote loads from extension pages with a content security policy ([#64](https://github.com/alvarotroya/tabspoon/issues/64)) ([62f1100](https://github.com/alvarotroya/tabspoon/commit/62f110006f9ef4c0e4bfd8b48e710942b35525f3))

## [0.3.0](https://github.com/alvarotroya/tabspoon/compare/v0.2.0...v0.3.0) (2026-12-16)


### Features

* support Firefox desktop ([#25](https://github.com/alvarotroya/tabspoon/issues/25)) ([06485cf](https://github.com/alvarotroya/tabspoon/commit/06485cf85b5b306f6d01cbbec4fd6ceede28dee8))


### Bug Fixes

* clear the Biome warnings and three accessibility issues ([#23](https://github.com/alvarotroya/tabspoon/issues/23)) ([42b3d7d](https://github.com/alvarotroya/tabspoon/commit/42b3d7dfa852575d1dfcf3355cd91071a85544c5))
* nine bugs from a code review and manual testing ([#38](https://github.com/alvarotroya/tabspoon/issues/38)) ([3e9a487](https://github.com/alvarotroya/tabspoon/commit/3e9a4874fa60a5a3cc086c9481776bd251b2b52d))

## [0.2.0](https://github.com/alvarotroya/tabspoon/compare/v0.1.0...v0.2.0) (2026-12-16)


### Features

* **ui:** new extension icon ([#20](https://github.com/alvarotroya/tabspoon/issues/20)) ([984efb7](https://github.com/alvarotroya/tabspoon/commit/984efb78063eb5bb84fc7e8c54e72abcb189bf4f))

## 0.1.0 (2026-12-16)


### ⚠ BREAKING CHANGES

* the extension and its zip are now called Tabspoon.

### Features

* add bookmark buffer with folding ([028fad4](https://github.com/alvarotroya/tabspoon/commit/028fad4e85119194e2562583db9687d19bd77e1f))
* add URL view, :m/:t and command-line completion ([4227765](https://github.com/alvarotroya/tabspoon/commit/4227765c8c2c4d8931f9f61bd80415ee5d3704c1))
* editable URLs, content-sized layout and nvim themes ([25ffd41](https://github.com/alvarotroya/tabspoon/commit/25ffd41eca182d0efea1cfe906ee5f5d43a39cea))
* **media:** generate store screenshots, demo GIF and social preview ([0a088e9](https://github.com/alvarotroya/tabspoon/commit/0a088e9ee15a64740174fd7b2d4f06b97cb54db0))
* oil.nvim-style tab editor extension MVP ([3a83d5f](https://github.com/alvarotroya/tabspoon/commit/3a83d5fcd3ed601171ac031cb3255d858492cc29))
* tab mode, themes, custom CSS, sort, group by domain and dedup ([6ae1829](https://github.com/alvarotroya/tabspoon/commit/6ae182929e8310f9e567e68a182ad2fc5fbe6a4b))


### Bug Fixes

* bookmark buffer bugs found in manual testing ([4ffee47](https://github.com/alvarotroya/tabspoon/commit/4ffee47d0da0bfe7f5ed55753ee0fbd37876c739))
* smaller bookmark buffer issues from manual testing ([09fb09f](https://github.com/alvarotroya/tabspoon/commit/09fb09f4be44eae0d4c7cad494905105a77b4a81))
* URL editing at line end and title column width ([00c186b](https://github.com/alvarotroya/tabspoon/commit/00c186b5638fbcad977c8be72b11b542669e020e))


### Code Refactoring

* rename tabbuf to Tabspoon ([f3d09b2](https://github.com/alvarotroya/tabspoon/commit/f3d09b2ad026184490d7a984e2a90ee72a032c38))


### Continuous Integration

* release with release-please and attach the zip, checksums and provenance ([ec38cba](https://github.com/alvarotroya/tabspoon/commit/ec38cbaaa83abefdd603cbcb11f6bfe16290bf76))

Release notes are added above this line by [release-please](https://github.com/googleapis/release-please), from the [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) on `main`. Each release also has a [GitHub release](https://github.com/alvarotroya/tabspoon/releases) with the extension zip, `SHA256SUMS` and a build provenance attestation.
