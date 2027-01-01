# Third-party notices

SOLUI's [Apache-2.0 license](LICENSE) applies to project-owned software and documentation. Third-party components retain their applicable licenses. SOLUI project names and logos are outside the software license grant. Benchmark material from other sources retains any applicable terms from those sources.

| Component | License and distribution |
| --- | --- |
| Roboto Variable | SIL Open Font License 1.1. App builds include the Latin variable font and its copyright and license text in `third-party-licenses.txt`. [Roboto](https://github.com/googlefonts/roboto-3-classic) |
| Google Material Design Icons | Apache License 2.0. The compiler can emit selected SVG paths with accessibility attributes and theme colors. App builds include the license in `third-party-licenses.txt`. [Material Icons](https://github.com/google/material-design-icons#license) |
| axe-core and the axe-core Playwright integration | Mozilla Public License 2.0. These npm dependencies are used for verification. Keep their license and applicable source notices when redistributing the covered files. [axe-core](https://github.com/dequelabs/axe-core) · [Playwright integration](https://github.com/dequelabs/axe-core-npm) |

The npm lockfiles identify the other CLI and benchmark dependencies and their versions. The source repository and CLI tarball do not include a copy of `node_modules`. An app author who adds a host bundle, stylesheet, imported design or other asset is responsible for preserving any notices that accompany it.
