/**
 * 站点运行时配置。
 *
 * apiBase 留空 = 纯本地模式（IndexedDB，永久可玩，不依赖任何服务）。
 * 填入已部署的后端地址并把 mode 改为 'online'，即可切到云端校验模式。
 *
 * 例：
 *   apiBase: 'https://blindbox-api.example.com',
 *   mode: 'online'
 */
window.BLINDBOX_CONFIG = {
  apiBase: 'https://37pa8dbyxjpu8b5lun3.traesite.cn',
  mode: 'local',
};
