# TODO

## 优先级最高

### 1. 搜索与过滤
- [x] 按标题关键字搜索 session
- [x] 按更新时间排序
- [x] 过滤今天、本周、本月
- [x] 过滤当前文件夹、子目录、全部 workspace

### 2. Session 详情面板
- [x] 展示 session id、标题、目录、创建时间、更新时间
- [x] 展示模型、agent、token、cost
- [ ] 在详情面板内展示最近几条消息摘要
- [ ] 在详情面板内展示导出 Markdown 预览

### 3. 收藏 / 置顶
- [x] 给常用 session 标星
- [x] 置顶显示在当前项目顶部
- [x] 收藏信息存在 VSCode `globalState`，不改 OpenCode 数据库

### 4. 批量操作
- [x] 批量导出当前文件夹下的 session 为 Markdown
- [x] 批量删除旧 session
- [x] 一键导出当前项目全部 session

### 5. Fork / Continue 操作
- [x] 右键新增 `Fork Session`
- [x] 执行 `opencode --session <id> --fork --port <port>`
- [x] 适合基于历史上下文开新分支任务

## 很实用的增强

### 6. 按子目录分组
- [x] 当前是 workspace folder 分组
- [x] 可以再按 `session.directory` 子目录分组
- [x] 适合 monorepo，例如 `frontend/`、`backend/`、`docs/`

### 7. 按日期分组
- [x] `Today`、`Yesterday`、`This Week`、`This Month`、`Older`

### 8. 展示修改统计
- [x] OpenCode session 表里有 `summary_additions`、`summary_deletions`、`summary_files`
- [x] 在列表里显示：`3 files · +120 -45`

### 9. 导出增强
- [x] `Export Markdown`
- [x] `Export JSON`
- [x] `Export Sanitized Markdown`
- [x] `Export Sanitized JSON`
- [x] 导出后自动打开 Markdown 文件

### 10. 复制能力增强
- [x] Copy Session ID
- [x] Copy Resume Command：`opencode --session <id>`
- [x] Copy Markdown Link：生成可跳转到 session 的链接

## 和另一个插件联动

### 11. 把文件/选区发送到指定 session
- [ ] 现在 `opencode-context-menu` 是右键发送上下文
- [ ] 可以扩展为：右键文件/选区后选择目标 session
- [ ] 或在 Session Explorer 里设定"当前目标 session"

### 12. 设置 Active Session
- [ ] 在 Session Explorer 右键某个 session：`Set as Active Session`
- [ ] context-menu 插件发送文件时默认发到这个 session
- [ ] 这个会让两个插件形成闭环

## 扩展功能

### 17. Session 管理增强
- [x] Session 重命名
- [x] Session 归档 / 取消归档
- [x] 分组模式切换：目录、日期、agent、模型
- [x] 自动刷新
- [x] Session 标签
- [x] Webview 详情面板

## 更高级但有价值

### 13. Session 时间线
- [x] 展示 user / assistant 消息时间线
- [x] 点击某条消息可导出片段
- [x] 类似轻量 transcript viewer

### 14. Session 内文件引用提取
- [x] 从消息里识别 `@path/to/file`
- [x] 在详情里列出"涉及文件"
- [x] 点击可打开对应文件

### 15. 项目 Session 健康清理
- [x] 找出空 session、默认标题 session、很久未更新 session
- [x] 提供清理建议
- [x] 删除前必须确认

### 16. 状态栏集成
- [x] 状态栏显示当前项目 session 数量
- [x] 点击打开 Session Explorer
- [ ] 如果有 Active Session，显示当前 session 标题

### 18. 可靠性与兼容性
- [x] CLI 调用超时、输出上限和诊断日志
- [x] 使用实际消息数确认空 session
- [x] 健康清理默认归档，永久删除二次确认
- [x] 批量导出防重、防覆盖和远程 URI 支持
- [x] 注册可打开 session 的 VSCode URI
- [x] 多根工作区按最具体目录归属 session
- [x] 自动刷新仅在视图可见时运行，并合并并发查询
- [ ] 优先使用官方 Session CLI / Server API，数据库作为兼容回退
- [ ] 展示 Fork 和其他子 session

## 下一步路线建议

1. 先做 `搜索/过滤 + 日期分组` ✅ 已完成
2. 再做 `详情面板 + 修改统计` ✅ 已完成
3. 然后做 `收藏/置顶 + 批量导出` ✅ 已完成
4. 继续做 `Fork Session + 批量删除` ✅ 已完成
5. 最后做 `与 context-menu 插件联动`
