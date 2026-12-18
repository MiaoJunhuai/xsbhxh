# Web 字体

## 荣誉榜标题宋体

`honor-title-serif-bold.woff2` 是荣誉榜页「最佳 / 人气」大标题和首页「荣誉榜」标题在系统没有中文宋体时的回退字体，CSS 里的字体名是 `XSB Honor Serif`。

- 来源：思源宋体 SC Bold（Source Han Serif SC 2.003，Adobe / Google）。
- 授权：SIL Open Font License 1.1，完整许可见 `OFL-SourceHanSerif.txt`。
- 改动：只保留这 6 个标题用字、`荣誉榜` 和 ASCII 字符；内部字体名按 OFL 要求改为 `XSB Honor Serif`（保留原版权声明）；字形未改。
- 只有前面几项系统宋体都不可用时（典型为 iOS Safari）才真正下载，当前文件约 23KB。
- 字符集和子集生成记录在 `资源\临时\2026-12-17-手机宋体回退\`（该目录是临时排查资料，按登记日期清理；以后标题词变化时可参照重新切子集）。

## 锦旗文字楷体

`XSB-BannerKai-Regular.woff2` 是结账工具锦旗文字在系统没有中文楷体时的回退字体（典型为 iPhone Safari），CSS 里的字体名是 `XSB Banner Kai`；Windows / macOS 仍优先用系统楷体，只有前面的 `STKaiti` / `KaiTi` / `Kaiti SC` 都没有时才下载。

- 来源：霞鹜文楷 Regular（LXGW WenKai，v1.530，FONTWORKS Klee One 衍生，LXGW 维护）。
- 授权：SIL Open Font License 1.1，完整许可见 `OFL-LXGWWenKai.txt`。
- 改动：按 GB2312 全部字符 + ASCII + 常用标点切成子集；内部字体名改为 `XSB Banner Kai`（保留原版权声明）；字形未改；约 1.6MB。
- 字符集和子集生成记录在 `资源\临时\2026-12-18-结账工具调整\`（临时目录，按登记日期清理；以后要补字时可参照重新切子集）。
