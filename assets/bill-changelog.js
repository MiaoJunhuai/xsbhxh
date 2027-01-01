/* ============================================================
 * 团长结账工具 · 云账单前端模块｜更新日志与 Bug 反馈
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：CHANGELOG 数据与更新日志弹窗（openChangelog）、⑨ Bug 反馈入口。
 * 注意：更新日志数组约 800 行纯数据；追加版本条目改这里（不是主文件）。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

/* ============================================================
 * ⑨ Bug 反馈
 * ============================================================ */
const BUG_FEEDBACK_URL = 'https://kook.vip/n3bxNF';

function openBugReport() {
  openUiModal({
    title: 'Bug 反馈',
    body:
      '<p>遇到问题可以去 KOOK 频道反馈。说清楚这几项，方便定位：</p>' +
      '<p class="ui-note">哪张账单（日期 / 远征类型 / 账单名称）、点了什么、期望看到什么、实际看到什么；有截图更好。</p>' +
      '<p class="ui-link-row"><code id="kookUrl">' + ESC(BUG_FEEDBACK_URL) + '</code>' +
      '<button type="button" class="auth-mini" id="copyKookUrl">复制链接</button></p>',
    onMount: (body) => {
      const btn = body.querySelector('#copyKookUrl');
      if (!btn) return;
      btn.addEventListener('click', () => {
        copyText(BUG_FEEDBACK_URL).then(() => {
          btn.textContent = '已复制 ✓';
          setTimeout(() => { btn.textContent = '复制链接'; }, 1600);
        }).catch(() => toast('复制失败，手动选中链接复制', 'err'));
      });
    },
    buttons: [
      { label: '打开 KOOK 频道', cls: 'btn', onClick: () => window.open(BUG_FEEDBACK_URL, '_blank', 'noopener') },
      { label: '关闭', cls: 'btn btn-secondary' }
    ]
  });
}

/* ============================================================
 * 更新日志：从 2026-12-11 这一版开始记录
 * 每条按「Bug 修复 / 新功能 / 优化体验」分区，渲染时自动分组
 * 新的一版加在数组最前面（弹窗从最上面往下排），版本号和发布 commit 说明一致
 * ============================================================ */
const CHANGELOG = [
  {
    version: 'v0.6.62-1d',
    date: '2027-01-02',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '首页的历届活动合影支持按住左右拖动：自动滚动时也能快速拖到想看的照片，松手后从当前位置继续滚动；轻点照片仍然打开大图。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.61-1d',
    date: '2027-01-01',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复偶尔加载不出账单、出现英文报错的问题：加载失败会自动重试，仍然失败会提示刷新页面。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单查询页的「共 N 张」挪到「云端账单 / 本地文件夹」切换按钮旁边，一眼就能看到。',
          '交易税表头右侧新增说明按钮，可查看摆摊阶梯交易税率和当面交易税说明。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.50-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端标题栏的「更新日志」「Bug 反馈」「设置团长信息」按钮改为右对齐，和电脑端一致。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.49-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '认证团长管理入口移到「设置团长信息」里，有人申请认证时会显示小红点。',
          '「取消认证」改为二次确认：需等 3 秒倒计时结束后才能点确认。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.48-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复给账单金额打勾后，状态没有立刻从「可领」变成「已领」的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.47-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复账单截图里「已领」勾选框看不清有没有勾上的问题。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '调整账单详情顶部团长铭牌一行的间距，上下更均匀。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.46-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端账单详情点姓名不再重复弹出「职业」气泡，职业仍显示在名字下面。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.45-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复 iPhone 上锦旗竖排文字位置偏移的问题。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端人员名单的名字下方会显示职业。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.44-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端支付方式说明浮窗超出屏幕、被顶部导航遮住的问题。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '批量导入名单的说明和示例改为常驻显示，粘贴框默认为空。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.43-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端「团长付队长」模式下队长金额显示不对的问题，现在显示整队总额。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端调整队伍改为长按分界线再拖动；人员行的金额和打勾排版更清楚。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.42-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '电脑端日期选择器改为日历面板，选好日期点「确定」才生效，支持翻年月和键盘选日。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.41-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端调整队伍时拖动分界线不顺手、被列表滚动打断的问题。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端调整队伍窗口改为全屏卡片，编辑页底部操作栏压成一行。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.40-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '手机端账单编辑页改为两层：先看摘要，点开再全屏编辑，可左右滑动切换物品和人员。',
          '手机端支持批量修改全部物品的状态、类型和税费。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端金额统一显示为「金币 …万 / 人民币 ¥…」，并适配深色模式和窄屏。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.39-1d',
    date: '2026-12-19',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端深色模式账单详情最后一张卡片底部多出横线的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.38-1d',
    date: '2026-12-19',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端深色模式账单详情名字和金额下方多出横线的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.37-1d',
    date: '2026-12-19',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复账单查询页第一次打开时看不到加载占位的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.36-1d',
    date: '2026-12-19',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '查询账单和打开详情时，加载中显示和真实内容相似的占位，请求很快时不会闪一下。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.35-1d',
    date: '2026-12-19',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复深色模式下金属铭牌投影几乎看不见、质感发平的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.34-1d',
    date: '2026-12-18',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手动切过夜间模式后，系统深浅色变化时网页不再跟着变的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.33-1d',
    date: '2026-12-18',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '新增夜间模式：默认跟随系统，导航栏可以手动切换浅色 / 夜间，并记住选择。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单查询、详情、编辑页和入会面试等页面都已适配夜间显示。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.32-1d',
    date: '2026-12-18',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复 iPhone 上锦旗竖排文字位置和电脑不一致的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.31-1d',
    date: '2026-12-18',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '账单查询的过滤条件新增「只看我关注的」（登录后可用）。'
        ]
      },
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复 iPhone 上锦旗文字排版不一致、手机端铭牌气泡被挤成多行的问题。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '电脑端团长铭牌气泡改为两行显示：铭牌威望值、已结清账单和带团人次。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.30-1d',
    date: '2026-12-17',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '页面打开更快：账单列表先显示，铭牌和星级随后补上；分享链接直达详情。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.29-1d',
    date: '2026-12-16',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '认证团长铭牌改为按威望值升级：每张已结清账单和成员人数都加分，已有等级只升不降。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '可查看升级进度，并按近期平均每团人数估算还差几张账单。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.28-1d',
    date: '2026-12-16',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复账号没有昵称时，登录后页面卡在反复加载的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.27-1d',
    date: '2026-12-16',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '账单好评率改为至少 5 人评价过才显示；结清 3 天后未评价会自动补好评。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '团长星级改为按有效账单计算；结清满 7 天后不能再评价或修改。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.26-1d',
    date: '2026-12-16',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '团长铭牌升级时会收到站内信息，打开是升级庆贺界面，还能看到离下一级还差几张账单。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.25-1d',
    date: '2026-12-15',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '账单详情新增「团长公告」，可保存多段公告模板并设置默认模板。',
          '账号页新增结账工具信息：认证状态、联系方式和账单统计。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.24-1d',
    date: '2026-12-15',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复结账工具按钮无反应、云端账单加载不出来、登录后仍显示游客的问题。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '注册表单改为在邮箱下方直接填验证码，发送后有 60 秒倒计时。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.23-1d',
    date: '2026-12-15',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '登录、注册、找回密码等入口都增加了人机验证。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.22-1d',
    date: '2026-12-15',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '注册改为邮箱验证码；账号页支持「忘记密码？」通过邮箱重设密码。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.21-1d',
    date: '2026-12-14',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '「下一波结账」升级为「下次结账时间段」：可设置开始时间、持续时间和地点，并显示当前状态与剩余时间。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单详情顶部按钮重新排布，游客也能看到「关注结账」按钮。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.20-1d',
    date: '2026-12-14',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '账号支持忘记密码找回：通过一次性链接重设密码，改好后其他设备上的旧登录会失效。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.19-1d',
    date: '2026-12-14',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '分配表里已打勾的金额状态改为「已领」，只勾一项时显示「部分已领」。'
        ]
      },
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端账单详情好评率被挤成竖排的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.18-1d',
    date: '2026-12-14',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单查询「查找角色名」右边新增清空按钮，点一下恢复全部账单。'
        ]
      },
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '手机端账单详情重新排版：物品和固定工资改为卡片，分配表精简，不用左右滑也能看全。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.17-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '复制账单链接时会带上账单名称，在群里一眼能看出是哪张。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.16-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '打开认证码 / 队长分享码链接时直接弹出兑换或粘贴窗口，不用再自己找按钮。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.15-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复登录过期后账单列表偶尔报错的问题：现在会自动续期，续不上就按游客正常加载。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.14-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '团长铭牌底图提前加载，页面刚打开时不再闪一下纯色块。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.13-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复 iPhone 上点输入框页面自动放大、日期框和输入框高度不齐、铭牌气泡跑出屏幕等问题。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单查询页和账单卡片重新排版，手机端更清爽。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.12-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '批量导入名单按「左边职业、右边名字」解析，不再误删以「职业」开头的行。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.11-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '批量导入名单时，以「职业」开头的行不再被当成表头删掉，认不出的职业显示「—」。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.10-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '批量导入名单时，职业或名字为空的行也会保留并显示「—」，不再整行消失。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.9-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '线上账单列表不再显示测试账单。'
        ]
      },
      {
        type: 'feature', title: '新功能',
        items: [
          '手机端查询页、编辑页和账单详情适配窄屏：卡片式排版、底部固定操作栏、输入框不再触发页面缩放。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.8-1d',
    date: '2026-12-12',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '更新日志里每个版本改成独立的浅色块，几版之间一眼分得开。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.7-1d',
    date: '2026-12-12',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单列表和详情左上角的日期改为上下两行：大号年月日，下方显示「周几 · 几天前」。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.6-1d',
    date: '2026-12-11',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '一人付所有模式下不再显示「队长」和队伍分享码。',
          '空账单不再显示成「已结清」，修复「只看没结的」筛选，金额为空不再出现半截单位。'
        ]
      },
      {
        type: 'feature', title: '新功能',
        items: [
          '过滤新增「只看我发布的账单」（需登录）；批量导入名单新增「只导入角色名」模式。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '标题栏新增「更新日志」按钮；过滤窗按时间、内容、发布者、状态分组重排。'
        ]
      }
    ]
  }
];
/* ============================================================
 * 更新日志未读提示（2027-01-01）：
 *   - 页面标题栏「更新日志」按钮：没看过最新一版时显示小红点（复用 .cert-btn.has-dot）
 *   - 点开更新日志即记为已读（localStorage 记住已读的最新版本号），红点消失
 *   - 未读时弹窗里最新一条标红并带「新」标签；已读后恢复普通样式
 *   - 以后发布新版本（CHANGELOG[0].version 变化）红点会再次出现
 * ============================================================ */
const CHANGELOG_SEEN_KEY = 'xsb_changelog_seen_v1';
/* 「新」标签的起始基线：更早的旧历史版本不补标「新」；
 * 从基线到最新之间、用户没读过的版本全部标「新」（以后跨日期 / 连续发多个版本也按这条规则）。 */
const CHANGELOG_NEW_BASELINE = 'v0.6.61-1d';
function changelogLatestVersion() {
  return (CHANGELOG[0] && CHANGELOG[0].version) || '';
}
function changelogIsUnread() {
  const cur = changelogLatestVersion();
  if (!cur) return false;
  let seen = '';
  try { seen = localStorage.getItem(CHANGELOG_SEEN_KEY) || ''; } catch (e) {}
  return seen !== cur;
}
function syncChangelogDot() {
  const btn = document.getElementById('changelogBtn');
  if (!btn) return;
  const unread = changelogIsUnread();
  btn.classList.toggle('has-dot', unread);
  if (unread) btn.setAttribute('aria-label', '更新日志（有新内容）');
  else btn.removeAttribute('aria-label');
}
function markChangelogSeen() {
  try { localStorage.setItem(CHANGELOG_SEEN_KEY, changelogLatestVersion()); } catch (e) {}
  syncChangelogDot();
}
/* 未读的新条目索引（最新在前）：
 *   - 已读版本在基线及之后：它之前（更新）的所有条目都算未读，全部标新；
 *   - 已读的是基线之前的旧版本 / 已合并的旧版本 / 没有已读记录：从基线到最新的条目全部标新；
 *   - 已读就是最新版本：没有新条目。
 * 更早的旧历史版本（基线之前）不补标「新」。 */
function changelogNewIndexes() {
  const cur = changelogLatestVersion();
  if (!cur) return [];
  let seen = '';
  try { seen = localStorage.getItem(CHANGELOG_SEEN_KEY) || ''; } catch (e) {}
  if (seen === cur) return [];
  const baselineIdx = CHANGELOG.findIndex((g) => g.version === CHANGELOG_NEW_BASELINE);
  const floorIdx = baselineIdx >= 0 ? baselineIdx : Math.max(0, CHANGELOG.length - 1);
  let seenIdx = -1;
  if (seen) seenIdx = CHANGELOG.findIndex((g) => g.version === seen);
  const upper = (seenIdx >= 0 && seenIdx <= floorIdx) ? seenIdx : floorIdx + 1;
  const out = [];
  for (let i = 0; i < upper; i++) out.push(i);
  return out;
}
function openChangelog() {
  const unread = new Set(changelogNewIndexes());
  const body = CHANGELOG.map((g, i) => {
    const isNewItem = unread.has(i);
    return '<div class="changelog-item' + (isNewItem ? ' is-new' : '') + '">' +
      '<div class="changelog-date">' +
        (g.version ? '<span class="changelog-ver">' + ESC(g.version) + '</span>' : '') +
        (isNewItem ? '<span class="changelog-new-tag">新</span>' : '') +
        '<span>' + ESC(g.date) + '</span>' +
      '</div>' +
      g.groups.map(grp =>
        '<div class="changelog-group changelog-' + ESC(grp.type) + '">' +
          '<div class="changelog-badge">' + ESC(grp.title) + '</div>' +
          '<ul>' + grp.items.map(it => '<li>' + ESC(it) + '</li>').join('') + '</ul>' +
        '</div>').join('') +
    '</div>';
  }).join('');
  openUiModal({
    title: '更新日志',
    body: body,
    buttons: [{ label: '知道了', cls: 'btn' }]
  });
  markChangelogSeen();
}
// 页面加载时同步红点；别的标签页看过更新日志后，这里也跟着隐藏
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncChangelogDot);
  else syncChangelogDot();
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', function (ev) {
    if (ev.key === CHANGELOG_SEEN_KEY) syncChangelogDot();
  });
}
