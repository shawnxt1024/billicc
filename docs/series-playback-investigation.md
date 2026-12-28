# 番剧媒体请求排查记录

## 已验证的区别

同一次启动使用本机加密会话恢复登录。账号接口确认登录成功。测试只检查平台允许的内容，媒体请求限定为前 12 字节。记录不包含账号 ID、Cookie、签名值和媒体地址。

| 样本 | 账号或取流结果 | 媒体响应 |
| --- | --- | --- |
| 热门普通投稿 | 地址中 mid 为正数，buvid 为空 | 206 |
| 番剧详情 | user_status.login 为 0，rights.can_watch 为 1 | 不涉及媒体 |
| 番剧 MP4 | 接口成功，非试看、非 DRM，mid 为 0 | 403 |
| 番剧 DASH 视频轨 | 接口成功，非试看、非 DRM，mid 为 0 | 403 |
| 游客访问同一集 | MP4 和 DASH 的 mid 均为 0 | 403 |
| 官方页加载同一集 | WebView2 能读出时长并完成跳转 | 未记录具体分段状态 |

上述番剧样本在 web/playurl 和 web/v2/playurl 两条路径均复现。补充 season_id、fnver 的对照没有改变结果。取流地址有签名且测试时未过期，这不能证明签名一定被服务器接受。buvid 为空也出现在成功样本中，无法单独解释差异。

## 两个独立问题

1. 会话识别。当前版本的 src-tauri/src/auth.rs 只恢复 SESSDATA。账号接口成功不保证番剧接口也识别同一账号。本次扫码实测两组会话的结果一致，详见下表。
2. 媒体服务器校验。站点页面和本机播放器使用不同的请求上下文。社区记录表明媒体服务器会检查来源和客户端信息。仅根据 HTTP 403 不能唯一确定拒绝原因。即便账号识别修复，也要重新验证媒体响应。

## 同一集的登录与请求环境对照

| 取流环境 | 账号接口 | 番剧详情 login | 媒体地址账号标识 | 结果 |
| --- | --- | --- | --- | --- |
| 原生端新扫码会话 | 已登录 | 0 | 未匹配当前账号 | 分段 403 |
| 同次扫码模拟重启，仅恢复 SESSDATA | 已登录 | 0 | 未匹配当前账号 | 分段 403 |
| 官方页 WebView2，带登录信息取流 | 未另查 | 1 | 正数 | MP4 元数据加载成功 |
| 官方页 WebView2，详情和取流请求省略凭据 | 未另查 | 0 | 非正数或缺失 | MP4 元数据加载成功 |

官方页测试使用同一季、同一集和相同的 HTML5 MP4 取流参数。只检查未标记为试看或 DRM 的视频，选择平台返回的受信任 HTTPS 线路。省略凭据指详情和取流接口，未注销整个窗口。测试未记录或复制完整媒体地址。原生接口未返回可用于判断缓存命中的 Age 或 X-Cache；不能据此排除缓存。

本例不支持将失败归因于重启丢失字段，也没有证据表明仅补账号 ID 可以解决。成功与失败的请求有不同的浏览器上下文、签发地址和可能不同的 CDN 节点，未单独隔离来源头、客户端信息或节点策略。元数据成功不代表完整播放或会员权限已验证。建议保留官方页真实会话和统一播放器，后续分开监测取流身份与媒体可用性。

## 对照实现

- [wiliwili 取流](https://github.com/xfangfang/wiliwili/blob/yoga/wiliwili/source/api/video_detail_api.cpp#L194-L215) 使用独立番剧接口。[播放器配置](https://github.com/xfangfang/wiliwili/blob/yoga/wiliwili/source/view/video_view.cpp#L807-L815) 单独处理媒体请求来源。
- [PiliPlus 取流](https://github.com/bggRGjQaUbCoE/PiliPlus/blob/main/lib/http/video.dart#L239-L304) 和 [播放引擎初始化](https://github.com/bggRGjQaUbCoE/PiliPlus/blob/main/lib/plugin/pl_player/controller.dart#L884-L893) 也分开处理接口请求与媒体请求。
- [社区番剧接口记录](https://github.com/pskdje/bilibili-API-collect/blob/main/docs/bangumi/videostream_url.md) 提及来源校验。社区记录不能代替平台针对本次请求给出的拒绝原因。

## 《鬼灭之刃》第一季复测

相同登录会话下，第 1 集原生接口返回完整来源，官方窗口加载 1424 秒。第 2 集原生接口返回试看，官方窗口加载 1426 秒。两集都挂载电视控制栏，未进行整集连续播放。新网页登录用户进入片库时，由官方会话直接校验所选集。原生接口的试看结果不能代表网页会话的实际权益。
