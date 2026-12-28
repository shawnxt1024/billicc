# <img src="public/bilicc.png" width="40" alt=""> Bilicc

[简体中文](README.md) · **English**

Bilicc is an independent Bilibili client built primarily for **Windows desktops** and designed for **remote control or keyboard navigation**. Connect your PC to a TV and use the arrow keys, OK, and Back to browse recommendations, search for videos, pick episodes, and control playback from the couch.

<p align="center">
  <a href="docs/images/home.webp"><img src="docs/images/home.webp" width="680" alt="Bilicc guest home screen with a sidebar and eight recommended videos. A pink outline marks the selected video."></a>
</p>

*Guest home screen. Click the screenshot to enlarge it. Press OK to open the highlighted video.*

## Install and get started

The installer and app interface are in Simplified Chinese. The menu names below match what you’ll see on screen.

1. Run [Bilicc_0.1.0_x64-setup.exe](https://github.com/shawnxt1024/billicc/releases/download/v0.1.0/Bilicc_0.1.0_x64-setup.exe) on a Windows x64 PC. Stay online during the first installation. Bilicc requires the Microsoft Edge WebView2 Runtime.
2. Launch Bilicc to open **For You (为你推荐)**. Select a video with the arrow keys, press **OK / Enter** to view its details, then confirm to play.
3. Press **Back / Esc** to reach the sidebar. Use Up and Down to choose Popular (热门视频), Categories (分类), or Search (搜索). Press Right or OK to enter.
4. For favorites, watch history, and followed series, select **Scan to sign in (扫码登录)** at the bottom of the sidebar. Scan the QR code with the Bilibili mobile app and confirm on your phone. The menu entry changes to My Account (我的账号).

If you downloaded the source code, see the [Windows build guide in Chinese](docs/development.md) to create the installer.

## Remote and keyboard controls

Use a USB or Bluetooth remote that sends standard keyboard events to Windows. Open **Settings → Remote Test (设置 → 遥控器检测)** to check which keys the app receives.

| Action | Remote or keyboard |
| --- | --- |
| Move the highlight | ↑ ↓ ← → |
| Open, select, or confirm | OK / Enter |
| Go back one level | Back / Esc / BrowserBack |
| Refresh recommendations | From the top row, press ↑ to select Refresh (刷新), then confirm |
| Change pages | Press ← or → at the edge of a row, or use PageUp / PageDown |
| Play or pause | OK / Enter, Space, or the play/pause key during playback |
| Seek backward or forward | Press ← or → during playback. Pause briefly to seek, or press Back to cancel the preview |
| Change quality, volume, speed, or on-screen comments | Press ↑ or ↓ during playback to open the controls, then use ← or → and confirm |
| Switch parts or episodes | Use PageUp / PageDown during playback, or select a part or episode in the controls |

## Search and playback

- **Pinyin search.** Type `gmzr`, `guimie`, or `guimiezhiren` with the on-screen or physical keyboard to find 鬼灭之刃. Press ↑ to choose a suggestion. Confirm a phrase to search immediately, or switch to composition mode (组词模式) to keep typing. Backspace deletes a character. Esc cancels the current pinyin or goes back.
- **Episodes.** Press ↓ on a series details page to browse up to 15 episodes per page. Confirm an episode, then choose play or resume.
- **Quality and on-screen comments.** The default preference is 720p. Select 1080p under Settings → Preferred Quality (设置 → 首选画质). Available quality depends on the video, your account permissions, and network conditions. On-screen comments (弹幕) are off by default. Toggle them in the playback controls.
- **Continue Watching and History.** Continue Watching (继续观看) uses playback positions saved on this PC. History (历史记录) shows the signed-in account’s Bilibili watch history. Clearing local progress leaves your online history intact.

## Sign-in and privacy

Bilicc encrypts sign-in data for the current Windows user and checks the session at startup. On a shared PC, sign out under My Account → Sign Out (我的账号 → 退出登录). Local search history and playback progress remain on the PC. You can clear them separately in Search and Settings.

Online suggestions are enabled by default. After you pause typing, Bilicc sends the current query to Bilibili for suggestions. Select 联想开 on the search keyboard to turn off suggestions and trending searches. Submitting a search still requires an internet connection.

Bilicc is a third-party client and is not affiliated with Bilibili.
