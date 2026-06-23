# 星禾识菇 AI Agent

星禾支教队面向乡村课堂制作的香菇与自然科普网站。项目使用原生 Node.js、HTML、CSS 和 JavaScript，无数据库和前端构建步骤，可直接部署在小型 VPS 上。

## 主要功能

- 纯文字科普聊天与图片观察，可按是否上传图片自动切换 Kimi 文字/视觉模型
- “小日月老师”Q 版角色会按句播放讲解，并根据对白切换倾听、思考、鼓励和安全提醒动作
- 浏览器内保留最近三轮对话，支持“那为什么呢？”等上下文追问
- 可手动选择 Kimi 模型，并显示循环推荐提问
- 注册申请由管理员审核，支持用户/管理员角色、拒绝记录删除和额度重置
- 按 Kimi 返回的 token usage 统计每个账号的额度积分
- 展示星禾团队介绍、课堂活动和宣传图片
- 手机相册图片自动压缩后上传，支持相机直接拍摄

## 本地运行

需要 Node.js 18 或更高版本。

```bash
cp .env.example .env
# 编辑 .env，填写 Kimi API 密钥、管理员密码和会话密钥
npm start
```

默认开发地址为 `http://127.0.0.1:5176`。若使用示例配置，则监听 `0.0.0.0:8080`。

首次启动时，服务会在 `data/users.json` 创建用户数据。该目录包含密码哈希、角色和额度信息，已被 Git 忽略，请勿提交。

## 环境变量

| 变量 | 用途 |
| --- | --- |
| `MOONSHOT_API_KEY` | Kimi 开放平台 API 密钥 |
| `PORT` | HTTP 端口 |
| `HOST` | 监听地址，公网部署通常为 `0.0.0.0` |
| `ADMIN_USERNAME` | 初始管理员登录名 |
| `ADMIN_PASSWORD` | 初始管理员密码，至少 8 位 |
| `SESSION_SECRET` | 会话签名密钥，应使用长随机字符串 |

## 项目结构

```text
server.mjs                 Node.js HTTP 服务、认证、权限、额度与 Kimi API
public/index.html          页面结构
public/styles.css          响应式视觉样式
public/app.js              前端交互、图片压缩与管理界面
public/assets/             星禾活动图片
public/assets/teacher/     小日月老师透明动画图集
2026星禾社会实践申报书.pdf   项目参考资料
星禾宣传.docx               团队宣传资料
```

## 部署

生产环境建议使用 systemd 或其他进程管理器，并在前方配置 HTTPS 反向代理。具体示例见 [部署说明.md](./部署说明.md)。

## 安全说明

`.env`、`部署信息.txt` 与 `data/` 不进入版本库。请勿把真实 API 密钥、管理员密码、会话密钥或用户数据库提交到 GitHub。
