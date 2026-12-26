# Embedded biodata fonts

These unmodified TrueType fonts are redistributed under the SIL Open Font License 1.1. The complete upstream license and attribution are in [OFL.txt](OFL.txt). The fonts are embedded as subsets in generated PDFs; they are not downloaded at runtime.

Source: the official, archived [Noto fonts repository](https://github.com/notofonts/noto-fonts). Retrieved 23 December 2026 from its `main` branch, under `hinted/ttf/<family>/<filename>`. The exact file digests below identify the bundled copies.

| Font | Embedded font version | SHA-256 |
| --- | --- | --- |
| NotoSans-Regular.ttf | 2.008 | `b85c38ecea8a7cfb39c24e395a4007474fa5a4fc864f6ee33309eb4948d232d5` |
| NotoSans-Bold.ttf | 2.008 | `c976e4b1b99edc88775377fcc21692ca4bfa46b6d6ca6522bfda505b28ff9d6a` |
| NotoSansDevanagari-Regular.ttf | 2.002 | `385e78e6359a9d88a0f243d53b1209d7548361ba2194e2b9ec779bcaa7e8949d` |
| NotoSansDevanagari-Bold.ttf | 2.002 | `19cc835a064c4af63e3c20feb54f5bf51dc25ffa52c0f493a23904572af8b26e` |

Upstream files:

- [Noto Sans Regular](https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf)
- [Noto Sans Bold](https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSans/NotoSans-Bold.ttf)
- [Noto Sans Devanagari Regular](https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansDevanagari/NotoSansDevanagari-Regular.ttf)
- [Noto Sans Devanagari Bold](https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansDevanagari/NotoSansDevanagari-Bold.ttf)
- [License](https://raw.githubusercontent.com/notofonts/noto-fonts/main/LICENSE)

The upstream license attributes the Noto Project Authors (2018). The font name tables also retain their original Google copyright notices: Noto Sans, 2015–2021 Google LLC; Noto Sans Devanagari, 2015–2022 Google Inc.

[PDFKit](https://pdfkit.org/docs/text.html) embeds and subsets the fonts; [Fontkit](https://github.com/foliojs/fontkit) applies OpenType shaping and positioning for Hindi. English and Devanagari runs share an alphabetic baseline. The renderer fails explicitly on unsupported glyphs instead of silently exporting empty boxes. No network access is involved in rendering.
