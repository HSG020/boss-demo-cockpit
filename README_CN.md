# boss-demo-cockpit · 纯本地零上传企业经营异常诊断驾驶舱

> 把任意导出的销售、订单或应收 CSV 表格直接拖进网页（自动识别 UTF-8 / GBK / GB18030 编码，数据绝不上传云端），3 秒自动揪出负毛利订单、超期应收压款、呆滞库存与隐藏王牌客户，一键打印 A4 诊断简报。

[**English README**](README.md) · [**联系与定制合作**](#联系我与定制合作)

![Executive Anomaly Cockpit Preview](assets/preview.png)

## 10 秒体验

```bash
git clone https://github.com/HSG020/boss-demo-cockpit.git
cd boss-demo-cockpit
python3 -m http.server 8080
```

浏览器打开 `http://localhost:8080`，把仓库自带的测试表 `sample_boss_orders_252.csv`（或贵司任意订单表）拖进页面即可秒出看板。

---

<!-- CONTACT_CN:START -->
## 联系我与定制合作

日常顺手、通用、能帮到大家的小工具我会持续免费开源；如果你有更复杂、高价值的商业项目需要落地，欢迎直接找我聊：

- **专注方向**：企业 AI 工作流与多智能体落地 · 数据清洗与决策驾驶舱定制 · 商业产品演示片与 3D/WebAR 视觉交付
- **微信直连（WeChat）**：`DMTGAI20`（加好友备注来意或「开源」）
- **Telegram**：[@kanyebow](https://t.me/kanyebow)
- **WhatsApp**：`@kanyebow`
- **X / Twitter**：[@shbow77](https://x.com/shbow77)
- **商务合作邮箱**：[kanye@studio.kanyebow.com](mailto:kanye@studio.kanyebow.com)
- **个人官网 & 390 个在线体验站**：[kanyebow.com](https://kanyebow.com) · [travisbow.com](https://travisbow.com) · [demo.kanyebow.com](https://demo.kanyebow.com)
- **AI 技能商店与全量对比目录**：[Agensi 16 套技能（含 3 免费）与 4 套组合包](https://www.agensi.io/r/KANYEBOW?to=/creators/kanye-bow&utm_source=github_cn) · [技能对比页](https://stack.travisbow.com/skills/)
- **作品与案例展厅**：[stack.travisbow.com/cases](https://stack.travisbow.com/cases)
- **中文自媒体入口**：微信公众号「**破维新境**」（回复 `开发` / `合作` / `学习` / `清单`）｜视频号「**黑士怪**」｜小红书「**小黑挖金机**」
<!-- CONTACT_CN:END -->
