/* 由 src/client 下的模块打包生成，请勿直接编辑。 */
;(() => {
  var __DSH_PLUGIN_ANICGATE__ = (function (exports) {
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    // src/client/react.ts
    var lib = null
    function initReact(React) {
      lib = React
    }
    function RL() {
      if (!lib) throw new Error('dsh-plugin-anicgate: React runtime is not initialized')
      return lib
    }
    /** 创建元素（等价 JSX.createElement；props 用宽松 Record 便于无 JSX 编写）。 */
    function h(type, props, ...children) {
      return (0, RL().createElement)(type, props ?? null, ...children)
    }
    function useS(initial) {
      return RL().useState(initial)
    }
    function useE(effect, deps) {
      RL().useEffect(effect, deps)
    }
    function useM(factory, deps) {
      return RL().useMemo(factory, deps)
    }
    function useC(fn, deps) {
      return RL().useCallback(fn, deps)
    }
    function useR(initial) {
      return RL().useRef(initial)
    }
    /** v1.18：稳定化页面组件，避免父级状态条轮询造成无关页面整树重渲染。 */
    function memo(component) {
      let wrapped = null
      function Memoized(props) {
        const R = RL()
        if (!wrapped) wrapped = R.memo(component)
        return R.createElement(wrapped, props)
      }
      return Memoized
    }
    function useId(prefix = 'tg') {
      return `${prefix}-${RL()
        .useId()
        .replace(/[^a-zA-Z0-9_-]/g, '')}`
    }
    // src/client/i18n/dict.ts
    var MESSAGES = {
      zh: {
        'app.title': '工具网关',
        'app.subtitle': '渐进披露 · 动态筛选 · 缓存优先',
        'gateway.github.label': 'dsh-plugin-anicgate',
        'gateway.github.repo': 'GitHub · xuanyuanchumo',
        'gateway.github.title': '在 GitHub 打开 dsh-plugin-anicgate 仓库（MIT 协议）',
        'gateway.github.aria': '打开 GitHub 仓库 dsh-plugin-anicgate（新窗口）',
        'gateway.github.ariaVersion':
          '打开 GitHub 仓库 dsh-plugin-anicgate 当前版本 v{version}（新窗口）',
        'gateway.nav.refresh': '刷新',
        'gateway.nav.github': 'GitHub',
        'gateway.state.enabled': '已启用',
        'gateway.state.disabled': '已停用',
        'gateway.mode.scope-restrict': '作用域限制',
        'gateway.policy.progressive': '渐进披露',
        'gateway.policy.pass-through': '未纳管透传',
        'gateway.policy.deny': '未纳管拒绝',
        'gateway.mode.dispatch-proxy': '调度代理（v2.0 预留）',
        'gateway.mode.observe-only': '只观察',
        'gateway.mode.fallback': '实际执行：{mode}',
        'gateway.a11y.status': '网关 v{version}，{sessions} 个会话，{active} 个活跃工具',
        'gateway.session.label': '当前会话',
        'gateway.session.all': '全局（不绑定会话）',
        'gateway.session.option': '{idx} · {steps} 步 · {active} 个可见',
        'gateway.conn.lost': '连接已断开，正在重试…',
        'gateway.degraded.title': '网关已降级为只观察模式（原因：{reason}）',
        'gateway.degraded.retry': '将在 {sec} s 后重试',
        'gateway.wsDegraded.backup': '工作空间策略文件损坏，已从备份恢复；请检查后重新保存',
        'gateway.wsDegraded.reset': '工作空间策略文件损坏，已重置为继承默认；请检查后重新保存',
        'gateway.error.code': '错误（{code}）',
        'gateway.error.retry': '重试',
        'gateway.loading': '加载中…',
        'gateway.action.save': '保存',
        'gateway.action.cancel': '取消',
        'gateway.action.close': '关闭',
        'gateway.action.confirm': '确认',
        'gateway.action.reset': '重置',
        'gateway.action.loadMore': '加载更多',
        'gateway.action.configure': '配置最小工具集',
        'gateway.action.restoreInherit': '恢复继承默认',
        'gateway.action.unlock': '解锁',
        'gateway.action.deny': '禁用',
        'gateway.action.undeny': '取消禁用',
        'gateway.action.why': '为什么',
        'gateway.action.accept': '采纳',
        'gateway.action.dismiss': '忽略',
        'gateway.tab.overview': '总览',
        'gateway.tab.workspaces': '工作空间',
        'gateway.tab.pool': '工具池',
        'gateway.tab.session': '当前会话',
        'gateway.tab.audit': '审计',
        'gateway.tab.config': '配置',
        'gateway.overview.caps': '网关与能力',
        'gateway.overview.version': '版本 {version} · API {api}',
        'gateway.overview.pool': '工具池',
        'gateway.overview.workspaces': '工作空间',
        'gateway.overview.budget': '预算仪表',
        'gateway.overview.stability': '稳定度',
        'gateway.overview.pool.total': '总工具数',
        'gateway.overview.pool.available': '可用',
        'gateway.overview.pool.managed': '已纳管',
        'gateway.overview.pool.unmanaged': '未纳管',
        'gateway.overview.pool.pending': '声明挂起',
        'gateway.overview.pool.overflow': '池容量',
        'gateway.overview.pool.plugins': '插件分组',
        'gateway.overview.pool.tokens': '全量 token 估算',
        'gateway.overview.pool.baseTokens': '常驻 token 估算',
        'gateway.overview.pool.saved': '预计节省 token',
        'gateway.overview.pool.deferLoading': '宿主延迟声明',
        'gateway.overview.pool.visibleRatio': '常驻/全量占比',
        'gateway.overview.ws.total': '工作空间总数',
        'gateway.overview.ws.configured': '已配置',
        'gateway.overview.ws.degraded': '存储状态',
        'gateway.overview.ws.normal': '正常',
        'gateway.overview.ws.hostSync': '宿主工作区同步',
        'gateway.overview.ws.hostSynced': '已同步 {count} 个',
        'gateway.overview.ws.hostUnsupported': '宿主未提供',
        'gateway.overview.budget.used': '当前会话估算 {used} / 上限 {max} tokens',
        'gateway.overview.budget.observing': '估算 {used} tokens（仅观测）',
        'gateway.overview.budget.over': '已超出预算',
        'gateway.overview.budget.noData': '当前未选中会话，无法计算预算占用',
        'gateway.overview.budget.dynamic': '动态预算',
        'gateway.overview.budget.static': '固定预算',
        'gateway.overview.budget.caps':
          '有效上限 {tools} 工具 / {tokens} tokens（静态上限 {maxTools} / {maxTokens}）',
        'gateway.overview.budget.promoted': '动态常驻 {count} 项',
        'gateway.overview.budget.ptcBypass':
          'PTC 投影直通：保留宿主 run_code 与程序内原生工具绑定，不施加 restrict/guard 裁剪。',
        'gateway.overview.admission.label': '准入',
        'gateway.overview.admission.open': '开放准入',
        'gateway.overview.admission.legacy-cap': '兼容上限',
        'gateway.overview.sources.base': '基础 {count}',
        'gateway.overview.sources.manual': '手动 {count}',
        'gateway.overview.sources.feedback': '反馈 {count}',
        'gateway.overview.modelVisible': '可见 {count}（豁免 {exempt}）',
        'gateway.overview.feature.presetAware': '预设感知',
        'gateway.overview.feature.dynamicBase': '频率晋升',
        'gateway.overview.feature.dynamicBudget': '动态预算',
        'gateway.overview.stability.fingerprint': '指纹（前 12 位）',
        'gateway.overview.stability.streak': '连续缓存命中',
        'gateway.overview.stability.changes': '近 20 步指纹变更',
        'gateway.overview.stability.cooldown': '冷却剩余步数',
        'gateway.overview.stability.none': '尚无会话数据',
        'gateway.overview.capOn': '可用',
        'gateway.overview.capOff': '缺失',
        'gateway.overview.action.pool': '查看工具池',
        'gateway.overview.action.workspaces': '管理工作空间',
        'gateway.overview.action.session': '查看当前会话',
        'gateway.overview.action.audit': '查看审计',
        'gateway.overview.action.config': '编辑配置',
        'gateway.pagination.label': '分页',
        'gateway.pagination.summary': '第 {from}–{to} 条 · 共 {total} 条 · 第 {page}/{pages} 页',
        'gateway.pagination.first': '首页',
        'gateway.pagination.prev': '上一页',
        'gateway.pagination.next': '下一页',
        'gateway.pagination.last': '末页',
        'gateway.pagination.pageSize': '每页',
        'gateway.pagination.sizeOption': '{n} 条',
        'gateway.pagination.pageAria': '第 {page} 页',
        'gateway.pagination.totalOnly': '共 {total} 条',
        'gateway.ws.empty': '该工作空间继承默认工具集，尚未配置最小工具集。',
        'gateway.ws.inherit': '继承默认',
        'gateway.ws.custom': '自定义',
        'gateway.ws.modeLabel': '工作空间模式',
        'gateway.ws.modeInheritNote':
          '继承默认：全部可用工具可见，不应用常驻 / 禁止 / 范围 / 自动拉取配置',
        'gateway.ws.configured': '已配置',
        'gateway.ws.unconfigured': '继承默认',
        'gateway.ws.current': '当前会话',
        'gateway.ws.hostWorkspace': 'DSH 宿主',
        'gateway.ws.hostWorkspaceTitle': 'DSH 宿主工作区 {id} · {sessions} 个会话',
        'gateway.ws.hostWorkspaceDetail':
          '来自 DSH 宿主工作区「{title}」，宿主记录 {sessions} 个会话；网关仅只读同步，不修改宿主记录。',
        'gateway.ws.sessionCount': '{count} 会话',
        'gateway.ws.hostSync.supported': '已同步宿主工作区 {count} 个',
        'gateway.ws.hostSync.unsupported': '当前宿主未提供工作区服务',
        'gateway.ws.scope': '限制允许范围（scope）',
        'gateway.ws.scope.restrict': '开启范围限制',
        'gateway.ws.scope.plugins': '允许的插件',
        'gateway.ws.scope.tools': '允许的工具',
        'gateway.ws.scope.tags': '允许的标签',
        'gateway.ws.scope.invalid': '开启范围限制后，至少选择一项插件 / 工具 / 标签',
        'gateway.ws.group': '{plugin}（{count} 个工具）',
        'gateway.ws.groupNone': '未归属插件',
        'gateway.ws.col.name': '工具',
        'gateway.ws.col.tags': '标签',
        'gateway.ws.col.tokens': 'Token',
        'gateway.ws.col.state': '状态',
        'gateway.ws.state.eligible': '允许',
        'gateway.ws.state.pinned': '常驻',
        'gateway.ws.state.denied': '禁止',
        'gateway.ws.state.mixed': '部分选中',
        'gateway.ws.outOfScope': '范围外',
        'gateway.ws.unavailable': '不可用',
        'gateway.ws.suggestion': '建议常驻（{sessions} 会话 {calls} 次）',
        'gateway.ws.autoPull.label': '自动拉取策略',
        'gateway.ws.autoPull.off': '关闭',
        'gateway.ws.autoPull.suggest': '建议',
        'gateway.ws.autoPull.auto': '自动',
        'gateway.ws.autoPull.autoNote': 'auto 模式下将自动晋升（每周至多 {max} 次）',
        'gateway.ws.preview': '影响预览',
        'gateway.ws.preview.summary': '常驻 {pinned} · 禁止 {denied} · 可解锁 {eligible}',
        'gateway.ws.preview.seed':
          '新会话 seed：{tools} 个工具 · 约 {tokens} tokens（较全量节省 {ratio}%）',
        'gateway.ws.preview.overBudget': 'pinned 优先，不裁剪；解锁余量为 0',
        'gateway.ws.preview.unmatched': 'scope 未匹配：{list}',
        'gateway.ws.preview.unmatchedEmpty': 'scope 项均已匹配工具池',
        'gateway.ws.save': '保存（{n} 项更改）',
        'gateway.ws.save.hint': '收紧下一步生效；新增常驻与放宽仅新会话生效',
        'gateway.ws.save.hintImmediate': '全部下一步生效（立即模式）',
        'gateway.ws.save.paused': '已暂停自动刷新（有未保存修改）',
        'gateway.ws.save.done': '工作空间策略已保存',
        'gateway.ws.save.failed': '保存失败（{code}）',
        'gateway.ws.conflict': '该工作空间已被其他窗口修改',
        'gateway.ws.conflict.load': '载入最新（放弃我的修改）',
        'gateway.ws.conflict.diff': '查看差异',
        'gateway.ws.conflict.hideDiff': '隐藏差异',
        'gateway.ws.delete.confirm':
          '确认恢复继承默认？该工作空间的最小工具集配置将被删除，此操作不可撤销。',
        'gateway.ws.delete.done': '已恢复继承默认',
        'gateway.ws.kbHint':
          '↑/↓ 移动 · Space/Enter 切换三态 · Shift+Space 反向 · Shift+Enter 整组循环 · Ctrl/Cmd+S 保存',
        'gateway.ws.switch.confirm': '有未保存修改，切换工作空间将放弃草稿，是否继续？',
        'gateway.ws.suggestion.accepted': '已加入常驻，新会话生效',
        'gateway.ws.suggestion.dismissed': '已忽略建议，进入冷却',
        'gateway.ws.deniedLimit': '禁止工具数量已达上限（{max}）',
        'gateway.ws.pinnedLimit': '常驻工具数量已达上限（{max}）',
        'gateway.ws.none':
          '尚未发现工作空间（需要宿主提供 workingDirectory 或在会话中使用工作目录）。',
        'gateway.pool.search': '搜索工具名 / 插件 / 说明 / 标签',
        'gateway.pool.filterState': '状态筛选',
        'gateway.pool.filterPlugin': '插件筛选',
        'gateway.pool.pluginOption': '{title} · {count} 个工具',
        'gateway.pool.catalog.summary':
          '宿主插件：已安装 {installed} · 活跃 {active} · 目录 {total}',
        'gateway.pool.catalog.sources': '目录来源：{sources}',
        'gateway.pool.catalog.unsupported': '宿主未暴露插件清单，当前按运行时归属展示',
        'gateway.pool.origin.official': '官方',
        'gateway.pool.origin.installed': '第三方',
        'gateway.pool.origin.runtime': '运行时',
        'gateway.pool.origin.preset': '预设',
        'gateway.pool.plugin.failed': '加载失败',
        'gateway.pool.plugin.disabled': '已禁用',
        'gateway.pool.all': '全部',
        'gateway.pool.clearFilters': '清空筛选',
        'gateway.pool.totalSummary': '{plugins} 个插件 · {tools} 个工具',
        'gateway.pool.unownedPlugin': '未归属插件',
        'gateway.pool.group.count': '{count} 个工具',
        'gateway.pool.group.active': '已可见 {count}',
        'gateway.pool.group.suspended': '挂起 {count}',
        'gateway.pool.group.denied': '禁用 {count}',
        'gateway.pool.group.expand': '展开该插件分组',
        'gateway.pool.group.collapse': '收起该插件分组',
        'gateway.pool.group.expandAll': '全部展开',
        'gateway.pool.group.collapseAll': '全部收起',
        'gateway.pool.group.pager':
          '共 {groups} 个插件分组 / {tools} 个工具 · 第 {page}/{pages} 页',
        'gateway.pool.pagination': '共 {total} 条',
        'gateway.pool.openAudit': '查看审计事件',
        'gateway.pool.openWorkspaces': '工作空间策略',
        'gateway.pool.audit': '审计',
        'gateway.pool.pickSession': '使用会话 {idx} 查看 / 解锁',
        'gateway.pool.col.name': '名称',
        'gateway.pool.col.state': '状态',
        'gateway.pool.col.tags': '标签',
        'gateway.pool.col.tokens': 'Token',
        'gateway.pool.col.availability': '可用性',
        'gateway.pool.col.actions': '操作',
        'gateway.pool.empty': '尚无工具注册。',
        'gateway.pool.state.active': '已可见',
        'gateway.pool.state.suspended': '已挂起',
        'gateway.pool.state.denied': '已禁用',
        'gateway.pool.state.absent': '未激活',
        'gateway.pool.state.manual': '仅手动',
        'gateway.pool.unmanaged': '未纳管',
        'gateway.pool.inferred': '动态托管',
        'gateway.pool.inferredTitle':
          '未纳管工具：按名称/描述与同义词表动态推断标签、关键词与风险，由 progressive 策略按需披露',
        'gateway.session.visibleSavings': '可见 {visible} · 省 {saved}%',
        'gateway.pool.unlockConfirm':
          '确认手动解锁「{tool}」？该工具将被加入当前会话可见集，并计入 token 预算。',
        'gateway.pool.denyConfirm': '确认禁用「{tool}」？该工具将从可见集移除，且不会被自动解锁。',
        'gateway.pool.undenyConfirm': '确认取消禁用「{tool}」？',
        'gateway.pool.unlock.done': '已解锁 {tool}',
        'gateway.pool.deny.done': '已禁用 {tool}',
        'gateway.pool.undeny.done': '已取消禁用 {tool}',
        'gateway.pool.needSession': '请先在上方选择一个会话，再执行解锁 / 禁用操作。',
        'gateway.explain.title': '工具解释：{tool}',
        'gateway.explain.state': '状态',
        'gateway.explain.chain': '原因链',
        'gateway.explain.next': '下一步建议',
        'gateway.explain.actions': '操作按钮',
        'gateway.explain.inPool': '在池中',
        'gateway.explain.managed': '已纳管',
        'gateway.explain.baseCandidate': '常驻候选',
        'gateway.explain.rank': '触发排名 #{rank}',
        'gateway.explain.score': '分数 {score}',
        'gateway.explain.signals': '命中信号',
        'gateway.explain.blocked': '阻塞',
        'gateway.explain.noSession': '请先选择会话，再打开工具解释。',
        'gateway.session.title': '当前会话',
        'gateway.session.openPool': '查看工具池',
        'gateway.session.openWorkspaces': '管理工作空间',
        'gateway.session.none': '尚无会话。发起一次对话后即可查看可见工具与决策。',
        'gateway.session.workspace': '所属工作空间',
        'gateway.session.workspaceMeta': '来源：{source} · 同步版本：{revision}',
        'gateway.session.source.workingDirectory': '宿主工作目录',
        'gateway.session.source.sessionHeader': '会话头 cwd',
        'gateway.session.source.none': '未解析',
        'gateway.session.inherit': '继承默认',
        'gateway.session.baseSet': '基础集（baseSet）',
        'gateway.session.promotedTools': '动态常驻（调用频率晋升）',
        'gateway.session.preset': '预设 {preset} · 作用域 {count} 工具',
        'gateway.session.presetBypass': '预设 {preset} · PTC 直通',
        'gateway.session.ptcBypass': 'PTC 投影直通（不裁剪）',
        'gateway.session.ptcBypassNote':
          '当前会话的预设仅暴露程序入口 run_code；网关按 PTC 投影直通，不施加 restrict/guard，保留程序内原生工具绑定与用户/工作空间显式禁用约束。',
        'gateway.session.dynamicBudget': '动态预算 {tools} 工具 / {tokens} tokens',
        'gateway.session.staticBudget': '固定预算 {tools} 工具 / {tokens} tokens',
        'gateway.session.pinnedSnapshot': '常驻快照（pinnedSnapshot）',
        'gateway.session.hostExempt': '模型可见与宿主豁免',
        'gateway.session.activeSet': '当前可见（activeSet）',
        'gateway.session.suspended': '挂起（suspended）',
        'gateway.session.denied': '禁用（denied）',
        'gateway.session.fingerprint':
          '指纹 {fp}（前 12 位）· 变更 {changes} 次 · 连续命中 {streak} · 冷却剩余 {cooldown} · 估算 {tokens} tokens · {steps} 步',
        'gateway.session.overBudget': '已超预算',
        'gateway.session.lastChange': '最近一次决策',
        'gateway.session.lastChange.none': '尚无决策记录。',
        'gateway.session.reasons': '原因',
        'gateway.session.blocked': '阻塞原因',
        'gateway.session.candidateHint': '候选提示',
        'gateway.session.emptyList': '（空）',
        'gateway.audit.title': '审计事件',
        'gateway.audit.filterQ': '全文搜索',
        'gateway.audit.filterQPlaceholder': '类型 / 工具 / 原因码 / 详情',
        'gateway.audit.filterKind': '类型过滤（前缀）',
        'gateway.audit.filterKindPlaceholder': '如 policy 或 workspace_profile',
        'gateway.audit.filterTool': '工具',
        'gateway.audit.filterToolPlaceholder': '如 bash',
        'gateway.audit.filterActor': '行为者',
        'gateway.audit.allActors': '全部行为者',
        'gateway.audit.filterWorkspace': '工作空间',
        'gateway.audit.allWorkspaces': '全部工作空间',
        'gateway.audit.filterReasonCode': '原因码',
        'gateway.audit.allReasonCodes': '全部原因码',
        'gateway.audit.filterTime': '时间范围',
        'gateway.audit.time.all': '全部时间',
        'gateway.audit.time.15m': '最近 15 分钟',
        'gateway.audit.time.1h': '最近 1 小时',
        'gateway.audit.time.24h': '最近 24 小时',
        'gateway.audit.time.7d': '最近 7 天',
        'gateway.audit.time.30d': '最近 30 天',
        'gateway.audit.actor.policy': '策略',
        'gateway.audit.actor.user': '用户',
        'gateway.audit.actor.guard': '守卫',
        'gateway.audit.actor.system': '系统',
        'gateway.audit.optionWithCount': '{value}（{count}）',
        'gateway.audit.summary.stored': '留存事件',
        'gateway.audit.summary.matched': '匹配结果',
        'gateway.audit.summary.dropped': '已淘汰',
        'gateway.audit.summary.retention': '保留期',
        'gateway.audit.summary.days': '{days} 天',
        'gateway.audit.summary.maxEntries': '容量上限',
        'gateway.audit.exportCsv': '导出 CSV',
        'gateway.audit.exportJson': '导出 JSON',
        'gateway.audit.exporting': '导出中…',
        'gateway.audit.export.done': '已导出 {count} 条事件',
        'gateway.audit.export.doneTruncated': '已导出 {count} / {total} 条事件（超出上限已截断）',
        'gateway.audit.export.failed': '导出失败',
        'gateway.audit.col.time': '时间',
        'gateway.audit.col.kind': '类型',
        'gateway.audit.col.actor': '行为者',
        'gateway.audit.col.tool': '工具',
        'gateway.audit.col.code': '原因码',
        'gateway.audit.col.workspace': '工作空间',
        'gateway.audit.col.detail': '详情',
        'gateway.audit.col.actions': '操作',
        'gateway.audit.action.detail': '详情',
        'gateway.audit.detail.title': '事件详情',
        'gateway.audit.detail.close': '收起',
        'gateway.audit.detail.raw': '原始脱敏字段（detail）',
        'gateway.audit.note':
          '仅保留脱敏字段（不含用户消息原文、路径与 agentId）；筛选、分页与导出均由服务端处理。',
        'gateway.audit.empty': '暂无匹配的审计事件。',
        'gateway.audit.openPool': '前往工具池',
        'gateway.audit.clearFilters': '清空筛选',
        'gateway.config.title': '当前生效配置',
        'gateway.config.revision': '配置版本 revision {revision}',
        'gateway.config.group.basic': '基础',
        'gateway.config.group.base': '常驻集',
        'gateway.config.group.budget': '预算',
        'gateway.config.group.filter': '筛选与解锁',
        'gateway.config.group.host': '宿主行为',
        'gateway.config.group.audit': '审计与指标',
        'gateway.config.group.workspace': '工作空间',
        'gateway.config.save': '保存配置',
        'gateway.config.saved': '配置已保存（revision {revision}）',
        'gateway.config.conflict': '配置已被其他窗口修改',
        'gateway.config.reload': '载入最新（放弃我的输入）',
        'gateway.config.invalid': '配置校验失败：{errors}',
        'gateway.config.readonly': '只读（高级部署项）',
        'gateway.config.default': '默认 {value}',
        'gateway.config.empty': '无配置数据',
        'gateway.config.remoteChanged': '配置已在其他窗口更新（revision {revision}）',
        'gateway.config.mode.dispatchProxyNote':
          'dispatch-proxy 为 v2.0 预留，当前按 scope-restrict 执行',
        'gateway.config.unmanagedPolicy.progressiveNote':
          'progressive：未纳管工具也按需披露——自动常驻官方只读核心 + gateway_tools 搜索/激活/释放 + 隐藏调用反馈精确放行。',
        'gateway.config.admissionPolicy.note':
          'open：不限制激活数量，预算仅观测；legacy-cap 兼容旧上限。',
        'gateway.config.budgetLegacySummary': '兼容预算（仅 legacy-cap 生效）',
        'gateway.config.presetAware.note':
          '预设感知：继承会话 Agent Preset 的真实工具作用域，限制基础集、发现候选与守卫边界；PTC 投影会话自动直通。',
        'gateway.config.dynamicBase.note': '频率晋升：仅 legacy-cap 生效；open 模式无需容量晋升。',
        'gateway.config.dynamicBudget.note':
          '仅 legacy-cap 强制预算上限；open 模式预算为 0 并仅作观测。',
        'gateway.config.warning.restartRequired': '已保存；工作空间存储目录变更需重启宿主后生效',
        'gateway.config.runtimeOnly':
          '当前宿主未提供配置持久化能力：保存仅本次运行生效，重启后将恢复 profile 配置。',
        'gateway.config.runtimeOnlyToast': '配置已热更新生效，但未写入宿主配置（重启后恢复）。',
        'gateway.config.persistFailedToast':
          '配置已热更新生效，但写入宿主配置失败（重启后可能恢复）；请检查宿主配置层或稍后重试。',
        'gateway.config.loadError': '配置刷新失败：{code}',
        'gateway.config.retry': '重试',
        'gateway.config.idleDemoteNote': '0 表示不启用；正数须在 14–90 之间',
        'gateway.config.baseToolsLimit': '常驻候选最多 {max} 个',
        'gateway.config.numberInvalid': '{field} 须为 {min}–{max} 的{kind}',
        'gateway.config.numberKind.integer': '整数',
        'gateway.config.numberKind.number': '数字',
        'gateway.ws.scope.limit': '{kind} 已达上限（{max}）',
        'gateway.ws.scope.kind.plugins': '允许的插件',
        'gateway.ws.scope.kind.tools': '允许的工具',
        'gateway.ws.scope.kind.tags': '允许的标签',
        'gateway.ws.scope.unmatched': '未匹配',
        'gateway.common.none': '无',
        'gateway.common.on': '开启',
        'gateway.common.off': '关闭',
        'gateway.common.yes': '是',
        'gateway.common.no': '否',
      },
      en: {
        'app.title': 'Tool Gateway',
        'app.subtitle': 'Progressive disclosure · Dynamic filtering · Cache-first',
        'gateway.github.label': 'dsh-plugin-anicgate',
        'gateway.github.repo': 'GitHub · xuanyuanchumo',
        'gateway.github.title': 'Open dsh-plugin-anicgate on GitHub (MIT)',
        'gateway.github.aria': 'Open dsh-plugin-anicgate repository on GitHub (new window)',
        'gateway.github.ariaVersion':
          'Open dsh-plugin-anicgate v{version} repository on GitHub (new window)',
        'gateway.nav.refresh': 'Refresh',
        'gateway.nav.github': 'GitHub',
        'gateway.state.enabled': 'Enabled',
        'gateway.state.disabled': 'Disabled',
        'gateway.mode.scope-restrict': 'Scope restrict',
        'gateway.policy.progressive': 'Progressive',
        'gateway.policy.pass-through': 'Pass-through',
        'gateway.policy.deny': 'Deny unmanaged',
        'gateway.mode.dispatch-proxy': 'Dispatch proxy (planned for v2.0)',
        'gateway.mode.observe-only': 'Observe only',
        'gateway.mode.fallback': 'Effective: {mode}',
        'gateway.a11y.status': 'Gateway v{version}, {sessions} sessions, {active} active tools',
        'gateway.session.label': 'Session',
        'gateway.session.all': 'Global (no session)',
        'gateway.session.option': '{idx} · {steps} steps · {active} visible',
        'gateway.conn.lost': 'Connection lost, retrying…',
        'gateway.degraded.title': 'Gateway degraded to observe-only ({reason})',
        'gateway.degraded.retry': 'Retrying in {sec}s',
        'gateway.wsDegraded.backup':
          'Workspace policy file was corrupted and restored from backup; please review and save again',
        'gateway.wsDegraded.reset':
          'Workspace policy file was corrupted and reset to inherit-default; please review and save again',
        'gateway.error.code': 'Error ({code})',
        'gateway.error.retry': 'Retry',
        'gateway.loading': 'Loading…',
        'gateway.action.save': 'Save',
        'gateway.action.cancel': 'Cancel',
        'gateway.action.close': 'Close',
        'gateway.action.confirm': 'Confirm',
        'gateway.action.reset': 'Reset',
        'gateway.action.loadMore': 'Load more',
        'gateway.action.configure': 'Configure minimal tool set',
        'gateway.action.restoreInherit': 'Restore inherit-default',
        'gateway.action.unlock': 'Unlock',
        'gateway.action.deny': 'Deny',
        'gateway.action.undeny': 'Undeny',
        'gateway.action.why': 'Why',
        'gateway.action.accept': 'Accept',
        'gateway.action.dismiss': 'Dismiss',
        'gateway.tab.overview': 'Overview',
        'gateway.tab.workspaces': 'Workspaces',
        'gateway.tab.pool': 'Tool pool',
        'gateway.tab.session': 'Session',
        'gateway.tab.audit': 'Audit',
        'gateway.tab.config': 'Config',
        'gateway.overview.caps': 'Gateway & capabilities',
        'gateway.overview.version': 'Version {version} · API {api}',
        'gateway.overview.pool': 'Tool pool',
        'gateway.overview.workspaces': 'Workspaces',
        'gateway.overview.budget': 'Budget',
        'gateway.overview.stability': 'Stability',
        'gateway.overview.pool.total': 'Total',
        'gateway.overview.pool.available': 'Available',
        'gateway.overview.pool.managed': 'Managed',
        'gateway.overview.pool.unmanaged': 'Unmanaged',
        'gateway.overview.pool.pending': 'Pending',
        'gateway.overview.pool.overflow': 'Capacity',
        'gateway.overview.pool.plugins': 'Plugin groups',
        'gateway.overview.pool.tokens': 'All-tools token estimate',
        'gateway.overview.pool.baseTokens': 'Base-set token estimate',
        'gateway.overview.pool.saved': 'Estimated tokens saved',
        'gateway.overview.pool.deferLoading': 'Host deferred tools',
        'gateway.overview.pool.visibleRatio': 'Base / all tools',
        'gateway.overview.ws.total': 'Workspaces',
        'gateway.overview.ws.configured': 'Configured',
        'gateway.overview.ws.degraded': 'Store state',
        'gateway.overview.ws.normal': 'Normal',
        'gateway.overview.ws.hostSync': 'Host workspace sync',
        'gateway.overview.ws.hostSynced': '{count} synced',
        'gateway.overview.ws.hostUnsupported': 'Not provided',
        'gateway.overview.budget.used': 'Session estimate {used} / limit {max} tokens',
        'gateway.overview.budget.observing': 'Estimate {used} tokens (observing)',
        'gateway.overview.budget.over': 'Over budget',
        'gateway.overview.budget.noData': 'No session selected; budget usage unavailable',
        'gateway.overview.budget.dynamic': 'Dynamic budget',
        'gateway.overview.budget.static': 'Static budget',
        'gateway.overview.budget.caps':
          'Effective limit {tools} tools / {tokens} tokens (static ceiling {maxTools} / {maxTokens})',
        'gateway.overview.budget.promoted': '{count} dynamic residents',
        'gateway.overview.budget.ptcBypass':
          'PTC projection bypass: keeps host run_code and programmatic native tool bindings intact without restrict/guard pruning.',
        'gateway.overview.admission.label': 'Admission',
        'gateway.overview.admission.open': 'Open',
        'gateway.overview.admission.legacy-cap': 'Legacy cap',
        'gateway.overview.sources.base': 'Base {count}',
        'gateway.overview.sources.manual': 'Manual {count}',
        'gateway.overview.sources.feedback': 'Feedback {count}',
        'gateway.overview.modelVisible': 'Visible {count} (exempt {exempt})',
        'gateway.overview.feature.presetAware': 'Preset aware',
        'gateway.overview.feature.dynamicBase': 'Frequency promotion',
        'gateway.overview.feature.dynamicBudget': 'Dynamic budget',
        'gateway.overview.stability.fingerprint': 'Fingerprint (first 12)',
        'gateway.overview.stability.streak': 'Cache hit streak',
        'gateway.overview.stability.changes': 'Fingerprint changes (last 20 steps)',
        'gateway.overview.stability.cooldown': 'Cooldown remaining (steps)',
        'gateway.overview.stability.none': 'No session data yet',
        'gateway.overview.capOn': 'available',
        'gateway.overview.capOff': 'missing',
        'gateway.overview.action.pool': 'Open tool pool',
        'gateway.overview.action.workspaces': 'Manage workspaces',
        'gateway.overview.action.session': 'Open current session',
        'gateway.overview.action.audit': 'Open audit',
        'gateway.overview.action.config': 'Edit config',
        'gateway.pagination.label': 'Pagination',
        'gateway.pagination.summary': 'Items {from}–{to} of {total} · page {page}/{pages}',
        'gateway.pagination.first': 'First page',
        'gateway.pagination.prev': 'Previous page',
        'gateway.pagination.next': 'Next page',
        'gateway.pagination.last': 'Last page',
        'gateway.pagination.pageSize': 'Per page',
        'gateway.pagination.sizeOption': '{n} / page',
        'gateway.pagination.pageAria': 'Page {page}',
        'gateway.pagination.totalOnly': '{total} items',
        'gateway.ws.empty':
          'This workspace inherits the default tool set; no minimal tool set configured yet.',
        'gateway.ws.inherit': 'Inherit default',
        'gateway.ws.custom': 'Custom',
        'gateway.ws.modeLabel': 'Workspace mode',
        'gateway.ws.modeInheritNote':
          'Inherit default: all available tools stay visible; pinned / denied / scope / auto-pull settings are ignored',
        'gateway.ws.configured': 'Configured',
        'gateway.ws.unconfigured': 'Inherit default',
        'gateway.ws.current': 'Current session',
        'gateway.ws.hostWorkspace': 'DSH host',
        'gateway.ws.hostWorkspaceTitle': 'DSH host workspace {id} · {sessions} sessions',
        'gateway.ws.hostWorkspaceDetail':
          'Synced read-only from DSH host workspace "{title}" ({sessions} host sessions); the gateway never modifies host records.',
        'gateway.ws.sessionCount': '{count} sessions',
        'gateway.ws.hostSync.supported': 'Synced {count} host workspaces',
        'gateway.ws.hostSync.unsupported': 'Host workspace service unavailable',
        'gateway.ws.scope': 'Restrict allowed scope',
        'gateway.ws.scope.restrict': 'Enable scope restriction',
        'gateway.ws.scope.plugins': 'Allowed plugins',
        'gateway.ws.scope.tools': 'Allowed tools',
        'gateway.ws.scope.tags': 'Allowed tags',
        'gateway.ws.scope.invalid':
          'With scope restriction on, select at least one plugin, tool or tag',
        'gateway.ws.group': '{plugin} ({count} tools)',
        'gateway.ws.groupNone': 'No plugin',
        'gateway.ws.col.name': 'Tool',
        'gateway.ws.col.tags': 'Tags',
        'gateway.ws.col.tokens': 'Tokens',
        'gateway.ws.col.state': 'State',
        'gateway.ws.state.eligible': 'Allowed',
        'gateway.ws.state.pinned': 'Pinned',
        'gateway.ws.state.denied': 'Denied',
        'gateway.ws.state.mixed': 'Mixed',
        'gateway.ws.outOfScope': 'Out of scope',
        'gateway.ws.unavailable': 'Unavailable',
        'gateway.ws.suggestion': 'Suggest pin ({sessions} sessions, {calls} calls)',
        'gateway.ws.autoPull.label': 'Auto-pull mode',
        'gateway.ws.autoPull.off': 'Off',
        'gateway.ws.autoPull.suggest': 'Suggest',
        'gateway.ws.autoPull.auto': 'Auto',
        'gateway.ws.autoPull.autoNote': 'Auto mode promotes automatically (at most {max} per week)',
        'gateway.ws.preview': 'Impact preview',
        'gateway.ws.preview.summary': 'Pinned {pinned} · Denied {denied} · Eligible {eligible}',
        'gateway.ws.preview.seed':
          'New-session seed: {tools} tools · ~{tokens} tokens ({ratio}% saved vs all tools)',
        'gateway.ws.preview.overBudget': 'Pinned first, never trimmed; unlock budget left: 0',
        'gateway.ws.preview.unmatched': 'Unmatched scope entries: {list}',
        'gateway.ws.preview.unmatchedEmpty': 'All scope entries match the tool pool',
        'gateway.ws.save': 'Save ({n} changes)',
        'gateway.ws.save.hint':
          'Tightening applies next step; new pins and relaxations apply to new sessions',
        'gateway.ws.save.hintImmediate': 'Everything applies next step (immediate mode)',
        'gateway.ws.save.paused': 'Auto-refresh paused (unsaved changes)',
        'gateway.ws.save.done': 'Workspace policy saved',
        'gateway.ws.save.failed': 'Save failed ({code})',
        'gateway.ws.conflict': 'This workspace was modified by another window',
        'gateway.ws.conflict.load': 'Load latest (discard my changes)',
        'gateway.ws.conflict.diff': 'Show diff',
        'gateway.ws.conflict.hideDiff': 'Hide diff',
        'gateway.ws.delete.confirm':
          'Restore inherit-default? This deletes the workspace minimal tool set irreversibly.',
        'gateway.ws.delete.done': 'Restored inherit-default',
        'gateway.ws.kbHint':
          '↑/↓ move · Space/Enter cycle state · Shift+Space reverse · Shift+Enter cycle group · Ctrl/Cmd+S save',
        'gateway.ws.switch.confirm':
          'Unsaved changes will be discarded when switching workspace. Continue?',
        'gateway.ws.suggestion.accepted': 'Added to pinned; applies to new sessions',
        'gateway.ws.suggestion.dismissed': 'Suggestion dismissed; cooling down',
        'gateway.ws.deniedLimit': 'Denied tool limit reached ({max})',
        'gateway.ws.pinnedLimit': 'Pinned tool limit reached ({max})',
        'gateway.ws.none':
          'No workspaces discovered yet (host must provide workingDirectory or a session working directory).',
        'gateway.pool.search': 'Search tool name / plugin / description / tag',
        'gateway.pool.filterState': 'State filter',
        'gateway.pool.filterPlugin': 'Plugin filter',
        'gateway.pool.pluginOption': '{title} · {count} tools',
        'gateway.pool.catalog.summary':
          'Host plugins: {installed} installed · {active} active · {total} cataloged',
        'gateway.pool.catalog.sources': 'Catalog sources: {sources}',
        'gateway.pool.catalog.unsupported':
          'Host exposes no plugin inventory; showing runtime attribution',
        'gateway.pool.origin.official': 'Official',
        'gateway.pool.origin.installed': 'Third-party',
        'gateway.pool.origin.runtime': 'Runtime',
        'gateway.pool.origin.preset': 'Preset',
        'gateway.pool.plugin.failed': 'Load failed',
        'gateway.pool.plugin.disabled': 'Disabled',
        'gateway.pool.all': 'All',
        'gateway.pool.clearFilters': 'Clear filters',
        'gateway.pool.totalSummary': '{plugins} plugins · {tools} tools',
        'gateway.pool.unownedPlugin': 'Unattributed plugin',
        'gateway.pool.group.count': '{count} tools',
        'gateway.pool.group.active': 'Active {count}',
        'gateway.pool.group.suspended': 'Suspended {count}',
        'gateway.pool.group.denied': 'Denied {count}',
        'gateway.pool.group.expand': 'Expand plugin group',
        'gateway.pool.group.collapse': 'Collapse plugin group',
        'gateway.pool.group.expandAll': 'Expand all',
        'gateway.pool.group.collapseAll': 'Collapse all',
        'gateway.pool.group.pager': '{groups} plugin groups / {tools} tools · page {page}/{pages}',
        'gateway.pool.pagination': '{total} tools',
        'gateway.pool.openAudit': 'Open audit events',
        'gateway.pool.openWorkspaces': 'Workspace policies',
        'gateway.pool.audit': 'Audit',
        'gateway.pool.pickSession': 'Use session {idx} to explain / unlock',
        'gateway.pool.col.name': 'Name',
        'gateway.pool.col.state': 'State',
        'gateway.pool.col.tags': 'Tags',
        'gateway.pool.col.tokens': 'Tokens',
        'gateway.pool.col.availability': 'Availability',
        'gateway.pool.col.actions': 'Actions',
        'gateway.pool.empty': 'No tools registered yet.',
        'gateway.pool.state.active': 'Active',
        'gateway.pool.state.suspended': 'Suspended',
        'gateway.pool.state.denied': 'Denied',
        'gateway.pool.state.absent': 'Inactive',
        'gateway.pool.state.manual': 'Manual only',
        'gateway.pool.unmanaged': 'Unmanaged',
        'gateway.pool.inferred': 'Auto-managed',
        'gateway.pool.inferredTitle':
          'Unmanaged tool: tags, keywords and risk are inferred dynamically from name/description and synonyms; exposed on demand in progressive mode.',
        'gateway.session.visibleSavings': 'Visible {visible} · {saved}% saved',
        'gateway.pool.unlockConfirm':
          'Unlock "{tool}" manually? It joins the active set and consumes token budget.',
        'gateway.pool.denyConfirm':
          'Deny "{tool}"? It is removed from the active set and will not auto-unlock.',
        'gateway.pool.undenyConfirm': 'Lift the manual deny on "{tool}"?',
        'gateway.pool.unlock.done': 'Unlocked {tool}',
        'gateway.pool.deny.done': 'Denied {tool}',
        'gateway.pool.undeny.done': 'Undenied {tool}',
        'gateway.pool.needSession': 'Select a session above before unlocking or denying tools.',
        'gateway.explain.title': 'Tool explain: {tool}',
        'gateway.explain.state': 'State',
        'gateway.explain.chain': 'Reason chain',
        'gateway.explain.next': 'Next step',
        'gateway.explain.actions': 'Actions',
        'gateway.explain.inPool': 'in pool',
        'gateway.explain.managed': 'managed',
        'gateway.explain.baseCandidate': 'base candidate',
        'gateway.explain.rank': 'trigger rank #{rank}',
        'gateway.explain.score': 'score {score}',
        'gateway.explain.signals': 'signals',
        'gateway.explain.blocked': 'blocked',
        'gateway.explain.noSession': 'Select a session before opening tool explain.',
        'gateway.session.title': 'Current session',
        'gateway.session.openPool': 'Open tool pool',
        'gateway.session.openWorkspaces': 'Manage workspaces',
        'gateway.session.none':
          'No sessions yet. Start a conversation to inspect visible tools and decisions.',
        'gateway.session.workspace': 'Workspace',
        'gateway.session.workspaceMeta': 'Source: {source} · synced revision: {revision}',
        'gateway.session.source.workingDirectory': 'Host working directory',
        'gateway.session.source.sessionHeader': 'Session header cwd',
        'gateway.session.source.none': 'Unresolved',
        'gateway.session.inherit': 'Inherit default',
        'gateway.session.baseSet': 'Base set',
        'gateway.session.promotedTools': 'Dynamic residents (frequency promoted)',
        'gateway.session.preset': 'Preset {preset} · {count} scope tools',
        'gateway.session.presetBypass': 'Preset {preset} · PTC bypass',
        'gateway.session.ptcBypass': 'PTC projection bypass',
        'gateway.session.ptcBypassNote':
          'This session preset exposes only the run_code programmatic entry; the gateway bypasses restrict/guard pruning to keep native tool bindings while still honoring explicit user and workspace denials.',
        'gateway.session.dynamicBudget': 'Dynamic budget {tools} tools / {tokens} tokens',
        'gateway.session.staticBudget': 'Static budget {tools} tools / {tokens} tokens',
        'gateway.session.pinnedSnapshot': 'Pinned snapshot',
        'gateway.session.hostExempt': 'Model visible & host exempt',
        'gateway.session.activeSet': 'Active set',
        'gateway.session.suspended': 'Suspended',
        'gateway.session.denied': 'Denied',
        'gateway.session.fingerprint':
          'Fingerprint {fp} (first 12) · {changes} changes · streak {streak} · cooldown {cooldown} · ~{tokens} tokens · {steps} steps',
        'gateway.session.overBudget': 'Over budget',
        'gateway.session.lastChange': 'Last decision',
        'gateway.session.lastChange.none': 'No decision recorded yet.',
        'gateway.session.reasons': 'Reasons',
        'gateway.session.blocked': 'Blocked',
        'gateway.session.candidateHint': 'Candidate hints',
        'gateway.session.emptyList': '(empty)',
        'gateway.audit.title': 'Audit events',
        'gateway.audit.filterQ': 'Full-text search',
        'gateway.audit.filterQPlaceholder': 'Kind / tool / reason code / detail',
        'gateway.audit.filterKind': 'Kind (prefix)',
        'gateway.audit.filterKindPlaceholder': 'e.g. policy or workspace_profile',
        'gateway.audit.filterTool': 'Tool',
        'gateway.audit.filterToolPlaceholder': 'e.g. bash',
        'gateway.audit.filterActor': 'Actor',
        'gateway.audit.allActors': 'All actors',
        'gateway.audit.filterWorkspace': 'Workspace',
        'gateway.audit.allWorkspaces': 'All workspaces',
        'gateway.audit.filterReasonCode': 'Reason code',
        'gateway.audit.allReasonCodes': 'All reason codes',
        'gateway.audit.filterTime': 'Time range',
        'gateway.audit.time.all': 'All time',
        'gateway.audit.time.15m': 'Last 15 minutes',
        'gateway.audit.time.1h': 'Last hour',
        'gateway.audit.time.24h': 'Last 24 hours',
        'gateway.audit.time.7d': 'Last 7 days',
        'gateway.audit.time.30d': 'Last 30 days',
        'gateway.audit.actor.policy': 'Policy',
        'gateway.audit.actor.user': 'User',
        'gateway.audit.actor.guard': 'Guard',
        'gateway.audit.actor.system': 'System',
        'gateway.audit.optionWithCount': '{value} ({count})',
        'gateway.audit.summary.stored': 'Stored events',
        'gateway.audit.summary.matched': 'Matched',
        'gateway.audit.summary.dropped': 'Dropped',
        'gateway.audit.summary.retention': 'Retention',
        'gateway.audit.summary.days': '{days} days',
        'gateway.audit.summary.maxEntries': 'Capacity',
        'gateway.audit.exportCsv': 'Export CSV',
        'gateway.audit.exportJson': 'Export JSON',
        'gateway.audit.exporting': 'Exporting…',
        'gateway.audit.export.done': 'Exported {count} events',
        'gateway.audit.export.doneTruncated':
          'Exported {count} of {total} events (truncated at cap)',
        'gateway.audit.export.failed': 'Export failed',
        'gateway.audit.col.time': 'Time',
        'gateway.audit.col.kind': 'Kind',
        'gateway.audit.col.actor': 'Actor',
        'gateway.audit.col.tool': 'Tool',
        'gateway.audit.col.code': 'Reason code',
        'gateway.audit.col.workspace': 'Workspace',
        'gateway.audit.col.detail': 'Detail',
        'gateway.audit.col.actions': 'Actions',
        'gateway.audit.action.detail': 'Details',
        'gateway.audit.detail.title': 'Event detail',
        'gateway.audit.detail.close': 'Collapse',
        'gateway.audit.detail.raw': 'Raw sanitized fields (detail)',
        'gateway.audit.note':
          'Sanitized fields only (no message text, paths or agentId); filtering, pagination and export are handled server-side.',
        'gateway.audit.empty': 'No matching audit events.',
        'gateway.audit.openPool': 'Open tool pool',
        'gateway.audit.clearFilters': 'Clear filters',
        'gateway.config.title': 'Effective configuration',
        'gateway.config.revision': 'Config revision {revision}',
        'gateway.config.group.basic': 'Basic',
        'gateway.config.group.base': 'Base set',
        'gateway.config.group.budget': 'Budget',
        'gateway.config.group.filter': 'Filter & unlock',
        'gateway.config.group.host': 'Host behavior',
        'gateway.config.group.audit': 'Audit & metrics',
        'gateway.config.group.workspace': 'Workspace',
        'gateway.config.save': 'Save config',
        'gateway.config.saved': 'Config saved (revision {revision})',
        'gateway.config.conflict': 'Configuration was modified by another window',
        'gateway.config.reload': 'Load latest (discard my input)',
        'gateway.config.invalid': 'Config validation failed: {errors}',
        'gateway.config.readonly': 'Read-only (advanced)',
        'gateway.config.default': 'default {value}',
        'gateway.config.empty': 'No config data',
        'gateway.config.remoteChanged':
          'Configuration updated in another window (revision {revision})',
        'gateway.config.mode.dispatchProxyNote':
          'dispatch-proxy is reserved for v2.0 and currently executes as scope-restrict',
        'gateway.config.unmanagedPolicy.progressiveNote':
          'progressive: unmanaged host tools are disclosed on demand — official read-only core base + gateway_tools search/activate/deactivate + exact hidden-call feedback admission.',
        'gateway.config.admissionPolicy.note':
          'open: no activation cap, budgets observe only; legacy-cap is compatibility-only.',
        'gateway.config.budgetLegacySummary': 'Legacy budget (legacy-cap only)',
        'gateway.config.presetAware.note':
          'Preset aware: inherits the session Agent Preset tool scope for base set, discovery candidates and guard boundaries; PTC projection sessions bypass automatically.',
        'gateway.config.dynamicBase.note':
          'Frequency promotion: legacy-cap only; open needs no capacity promotion.',
        'gateway.config.dynamicBudget.note':
          'Budgets are enforced only in legacy-cap; open reports 0 and observes only.',
        'gateway.config.warning.restartRequired':
          'Saved; restart the host to apply the workspace store directory change',
        'gateway.config.runtimeOnly':
          'This host does not expose config persistence: saves apply to the current run only and return to profile config after restart.',
        'gateway.config.runtimeOnlyToast':
          'Configuration hot-applied, but not written to host config (restored on restart).',
        'gateway.config.persistFailedToast':
          'Configuration hot-applied, but host config persistence failed (may revert on restart); check the host config layer or retry.',
        'gateway.config.loadError': 'Config refresh failed: {code}',
        'gateway.config.retry': 'Retry',
        'gateway.config.idleDemoteNote': '0 disables; positive values must be 14–90',
        'gateway.config.baseToolsLimit': 'At most {max} base candidates',
        'gateway.config.numberInvalid': '{field} must be a {kind} between {min} and {max}',
        'gateway.config.numberKind.integer': 'integer',
        'gateway.config.numberKind.number': 'number',
        'gateway.ws.scope.limit': '{kind} limit reached ({max})',
        'gateway.ws.scope.kind.plugins': 'Allowed plugins',
        'gateway.ws.scope.kind.tools': 'Allowed tools',
        'gateway.ws.scope.kind.tags': 'Allowed tags',
        'gateway.ws.scope.unmatched': 'unmatched',
        'gateway.common.none': 'None',
        'gateway.common.on': 'On',
        'gateway.common.off': 'Off',
        'gateway.common.yes': 'Yes',
        'gateway.common.no': 'No',
      },
    }
    var activeLocale = 'zh'
    var hostTranslate = null
    var localeVersion = 0
    var localeListeners = /* @__PURE__ */ new Set()
    /** 订阅活动语言/宿主翻译器变化：App 用其触发重渲染，使 slot 内文案随语言切换即时更新。 */
    function subscribeLocaleChange(listener) {
      localeListeners.add(listener)
      return () => {
        localeListeners.delete(listener)
      }
    }
    function notifyLocaleChange() {
      localeVersion += 1
      for (const listener of Array.from(localeListeners))
        try {
          listener()
        } catch {}
    }
    function setLocale(locale) {
      if (activeLocale === locale) return
      activeLocale = locale
      notifyLocaleChange()
    }
    function getLocale() {
      return activeLocale
    }
    function setHostTranslator(fn) {
      if (hostTranslate === fn) return
      hostTranslate = fn
      notifyLocaleChange()
    }
    function interpolate(text, vars) {
      if (!vars) return text
      let out = text
      for (const [key, value] of Object.entries(vars))
        out = out.split(`{${key}}`).join(String(value))
      return out
    }
    function t(key, vars) {
      if (hostTranslate)
        try {
          const viaHost = hostTranslate(key, vars)
          if (viaHost && viaHost !== key) return viaHost
        } catch {}
      return interpolate(
        (MESSAGES[activeLocale] ?? MESSAGES.zh)[key] ?? MESSAGES.zh[key] ?? key,
        vars,
      )
    }
    function normalizeLocale(raw) {
      return typeof raw === 'string' && raw.toLowerCase().startsWith('en') ? 'en' : 'zh'
    }
    // src/client/api.ts
    /**
     * 面板 HTTP 客户端：同源相对路径、桌面端标记头、GET 10s / 写 15s 超时、
     * 内存 ETag 缓存（If-None-Match → 304 复用）、AbortController 取消、统一错误码。
     */
    var GET_TIMEOUT_MS = 1e4
    var WRITE_TIMEOUT_MS = 15e3
    var DESKTOP_MARKER = 'x-dsh-tg-desktop'
    var ApiError = class extends Error {
      status
      code
      errors
      constructor(status, code, message, errors) {
        super(message ?? code)
        this.status = status
        this.code = code
        this.errors = errors
        this.name = 'ApiError'
      }
    }
    var getCache = /* @__PURE__ */ new Map()
    var MAX_CACHE_ENTRIES = 64
    function setCache(path, entry) {
      getCache.delete(path)
      while (getCache.size >= MAX_CACHE_ENTRIES) {
        const oldest = getCache.keys().next().value
        if (oldest === void 0) break
        getCache.delete(oldest)
      }
      getCache.set(path, entry)
    }
    function isAborted(err) {
      return err instanceof ApiError && err.code === 'ABORTED'
    }
    function makeAbort(external, ms) {
      const controller = new AbortController()
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, ms)
      const onAbort = () => controller.abort()
      if (external) {
        if (external.aborted) controller.abort()
        else external.addEventListener('abort', onAbort, { once: true })
      }
      return {
        signal: controller.signal,
        done: () => {
          clearTimeout(timer)
          external?.removeEventListener('abort', onAbort)
        },
        timedOut: () => timedOut,
      }
    }
    async function readEnvelope(res) {
      try {
        return await res.json()
      } catch {
        return null
      }
    }
    /** GET 请求：成功缓存 ETag；命中 304 复用缓存数据（若在途期间缓存被写请求清空，则改为无条件重取一次）。 */
    async function apiGet(path, opts = {}) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const force = opts.force === true || attempt > 0
        const cached = getCache.get(path)
        const headers = {
          accept: 'application/json',
          [DESKTOP_MARKER]: '1',
        }
        if (cached && !force) headers['if-none-match'] = cached.etag
        const guard = makeAbort(opts.signal, GET_TIMEOUT_MS)
        try {
          const res = await fetch(path, {
            method: 'GET',
            headers,
            signal: guard.signal,
            credentials: 'same-origin',
            cache: 'no-store',
          })
          if (res.status === 304) {
            if (cached && getCache.get(path) === cached) return cached.data
            if (attempt > 0) throw new ApiError(304, 'GW-E-604')
            continue
          }
          const payload = await readEnvelope(res)
          if (!res.ok || !payload || payload.ok !== true)
            throw new ApiError(
              res.status,
              payload?.code ?? 'GW-E-604',
              payload?.message,
              payload?.errors,
            )
          const etag = res.headers.get('etag') ?? ''
          if (etag)
            setCache(path, {
              etag,
              data: payload.data,
            })
          else getCache.delete(path)
          return payload.data
        } catch (err) {
          if (err instanceof ApiError) throw err
          if (opts.signal?.aborted) throw new ApiError(0, 'ABORTED')
          throw new ApiError(0, guard.timedOut() ? 'GW-E-604' : 'GW-E-604')
        } finally {
          guard.done()
        }
      }
      throw new ApiError(0, 'GW-E-604')
    }
    /** 写请求（POST/PUT/DELETE）：不自动重放；成功后清空读缓存。 */
    async function apiWrite(method, path, body, opts = {}) {
      const headers = {
        accept: 'application/json',
        [DESKTOP_MARKER]: '1',
      }
      if (method !== 'DELETE' || body !== void 0) headers['content-type'] = 'application/json'
      if (opts.ifMatch !== void 0) headers['if-match'] = String(opts.ifMatch)
      const guard = makeAbort(opts.signal, WRITE_TIMEOUT_MS)
      try {
        const res = await fetch(path, {
          method,
          headers,
          body: body === void 0 ? void 0 : JSON.stringify(body),
          signal: guard.signal,
          credentials: 'same-origin',
          cache: 'no-store',
        })
        const payload = await readEnvelope(res)
        if (!res.ok || !payload || payload.ok !== true)
          throw new ApiError(
            res.status,
            payload?.code ?? 'GW-E-604',
            payload?.message,
            payload?.errors,
          )
        getCache.clear()
        return payload.data
      } catch (err) {
        if (err instanceof ApiError) throw err
        if (opts.signal?.aborted) throw new ApiError(0, 'ABORTED')
        throw new ApiError(0, guard.timedOut() ? 'GW-E-604' : 'GW-E-604')
      } finally {
        guard.done()
      }
    }
    /** v1.9：工作空间影响预览（POST /workspaces/:idx/preview，纯计算，不清空 GET 缓存）。 */
    async function apiPreviewWorkspace(idx, patch, opts = {}) {
      const headers = {
        accept: 'application/json',
        'content-type': 'application/json',
        [DESKTOP_MARKER]: '1',
      }
      const guard = makeAbort(opts.signal, WRITE_TIMEOUT_MS)
      try {
        const res = await fetch(`${workspacePath(idx)}/preview`, {
          method: 'POST',
          headers,
          body: JSON.stringify(patch),
          signal: guard.signal,
          credentials: 'same-origin',
          cache: 'no-store',
        })
        const payload = await readEnvelope(res)
        if (!res.ok || !payload || payload.ok !== true)
          throw new ApiError(
            res.status,
            payload?.code ?? 'GW-E-604',
            payload?.message,
            payload?.errors,
          )
        return payload.data
      } catch (err) {
        if (err instanceof ApiError) throw err
        if (opts.signal?.aborted) throw new ApiError(0, 'ABORTED')
        throw new ApiError(0, guard.timedOut() ? 'GW-E-604' : 'GW-E-604')
      } finally {
        guard.done()
      }
    }
    var API = {
      status: '/api/tool-gateway/status',
      sessions: '/api/tool-gateway/sessions',
      pool: '/api/tool-gateway/pool',
      poolPlugins: '/api/tool-gateway/pool/plugins',
      explain: '/api/tool-gateway/explain',
      unlock: '/api/tool-gateway/unlock',
      deny: '/api/tool-gateway/deny',
      undeny: '/api/tool-gateway/undeny',
      audit: '/api/tool-gateway/audit',
      config: '/api/tool-gateway/config',
      workspaces: '/api/tool-gateway/workspaces',
    }
    function workspacePath(idx) {
      return `${API.workspaces}/${encodeURIComponent(idx)}`
    }
    function errorText(err) {
      if (err instanceof ApiError)
        return {
          code: err.code,
          status: err.status,
          ...(err.errors ? { errors: err.errors } : {}),
        }
      return {
        code: 'GW-E-604',
        status: 0,
      }
    }
    // src/client/pagination.ts
    /**
     * v1.15：列表面板分页纯函数（与 React 无关，便于单测）。
     * 页码从 1 开始；空列表始终返回 page=1 / pageCount=1，避免 UI 出现第 0 页。
     */
    /** 可选的每页条数（客户端缓存上限 500，因此不提供超过 100 的选项）。 */
    var PAGE_SIZES = [20, 50, 100]
    function normalizePageSize(value) {
      if (!Number.isFinite(value)) return 20
      const size = Math.trunc(value)
      if (size < 1) return 20
      return Math.min(500, size)
    }
    function pageCountOf(total, pageSize) {
      const size = normalizePageSize(pageSize)
      return Math.max(
        1,
        Math.ceil((Number.isFinite(total) && total > 0 ? Math.trunc(total) : 0) / size),
      )
    }
    function clampPage(page, pageCount) {
      const max = Math.max(1, Number.isFinite(pageCount) ? Math.trunc(pageCount) : 1)
      if (!Number.isFinite(page)) return 1
      return Math.min(max, Math.max(1, Math.trunc(page)))
    }
    function paginate(items, page, pageSize) {
      const size = normalizePageSize(pageSize)
      const total = items.length
      const pageCount = pageCountOf(total, size)
      const current = clampPage(page, pageCount)
      const start = (current - 1) * size
      const end = Math.min(total, start + size)
      return {
        page: current,
        pageCount,
        total,
        start: total === 0 ? 0 : start,
        end,
        items: total === 0 ? [] : items.slice(start, end),
      }
    }
    /** 生成页码窗口（最多 5 个连续页码，始终贴近首尾与当前页）。 */
    function pageWindow(page, pageCount, radius = 2) {
      const max = Math.max(1, Number.isFinite(pageCount) ? Math.trunc(pageCount) : 1)
      const current = clampPage(page, max)
      const span = Math.max(0, Math.trunc(radius)) * 2 + 1
      if (max <= span) return Array.from({ length: max }, (_, i) => i + 1)
      let start = Math.max(1, current - Math.trunc(span / 2))
      const end = Math.min(max, start + span - 1)
      start = Math.max(1, end - span + 1)
      return Array.from({ length: end - start + 1 }, (_, i) => start + i)
    }
    // src/client/ui.ts
    /** 通用 UI 基元 + 宿主主题语义 token 样式（由 client.js 的 meta.stylesheets 安装，不手工写 DOM 样式）。 */
    function Badge(props) {
      return h(
        'span',
        {
          className: `tg-badge tg-badge--${props.kind ?? 'muted'}`,
          title: props.title,
        },
        props.children,
      )
    }
    function Button(props) {
      return h(
        'button',
        {
          type: props.type ?? 'button',
          className: `tg-btn tg-btn--${props.variant ?? 'default'}`,
          disabled: props.disabled,
          title: props.title,
          'aria-label': props.ariaLabel,
          onClick: props.disabled ? void 0 : props.onClick,
        },
        props.children,
      )
    }
    function Card(props) {
      return h(
        'section',
        { className: `tg-card${props.className ? ` ${props.className}` : ''}` },
        props.title !== void 0
          ? h(
              'div',
              { className: 'tg-card-head' },
              h('h3', { className: 'tg-card-title' }, props.title),
              props.actions ? h('div', { className: 'tg-card-actions' }, props.actions) : null,
            )
          : null,
        props.children,
      )
    }
    function Empty(props) {
      return h(
        'div',
        { className: 'tg-empty' },
        h('p', { className: 'tg-empty-text' }, props.text),
        props.children ?? null,
      )
    }
    function ErrorBox(props) {
      return h(
        'div',
        {
          className: 'tg-error',
          role: 'alert',
        },
        h('span', null, t('gateway.error.code', { code: props.code })),
        props.onRetry
          ? h(
              Button,
              {
                variant: 'ghost',
                onClick: props.onRetry,
              },
              t('gateway.error.retry'),
            )
          : null,
      )
    }
    function Skeleton(props) {
      const n = props.cards ?? 3
      const items = []
      for (let i = 0; i < n; i += 1)
        items.push(
          h('div', {
            key: `sk-${i}`,
            className: 'tg-skeleton tg-card',
          }),
        )
      return h(
        'div',
        {
          className: 'tg-grid',
          'aria-busy': 'true',
          'aria-label': t('gateway.loading'),
        },
        items,
      )
    }
    function ProgressBar(props) {
      const max = props.max > 0 ? props.max : 1
      const ratio = Math.max(0, Math.min(1, props.value / max))
      const pct = Math.round(ratio * 100)
      return h(
        'div',
        {
          className: 'tg-progress',
          role: 'progressbar',
          'aria-valuemin': 0,
          'aria-valuemax': max,
          'aria-valuenow': props.value,
          'aria-label': props.label ?? 'progress',
        },
        h('div', {
          className: `tg-progress-fill${props.warn || ratio >= 0.8 ? ' tg-progress-fill--warn' : ''}`,
          style: { width: `${pct}%` },
        }),
      )
    }
    /** v1.15：统一分页条（页码窗口 + 首末页 + 每页条数），用于工具池 / 审计等长列表。 */
    function Pagination(props) {
      if (props.total <= 0) return null
      const size = normalizePageSize(props.pageSize)
      const pageCount = Math.max(1, Math.trunc(props.pageCount))
      const page = Math.min(pageCount, Math.max(1, Math.trunc(props.page)))
      const from = (page - 1) * size + 1
      const to = Math.min(props.total, page * size)
      const go = (target) => {
        const next = Math.min(pageCount, Math.max(1, Math.trunc(target)))
        if (props.disabled || next === page) return
        props.onPageChange(next)
      }
      const pages = pageWindow(page, pageCount)
      const sizes = props.pageSizes && props.pageSizes.length > 0 ? props.pageSizes : PAGE_SIZES
      const stepButton = (key, label, glyph, target, disabled) =>
        h(
          'button',
          {
            key,
            type: 'button',
            className: 'tg-btn tg-btn--default tg-pager-btn',
            'aria-label': label,
            title: label,
            disabled: props.disabled || disabled,
            onClick: () => go(target),
          },
          glyph,
        )
      return h(
        'nav',
        {
          className: 'tg-pager',
          'aria-label': t('gateway.pagination.label'),
        },
        h(
          'span',
          { className: 'tg-pager-info' },
          props.summary ??
            t('gateway.pagination.summary', {
              from,
              to,
              total: props.total,
              page,
              pages: pageCount,
            }),
        ),
        h(
          'div',
          { className: 'tg-pager-controls' },
          props.onPageSizeChange
            ? h(
                'label',
                { className: 'tg-pager-size' },
                h('span', { className: 'tg-pager-size-label' }, t('gateway.pagination.pageSize')),
                h(
                  'select',
                  {
                    className: 'tg-select tg-pager-select',
                    'aria-label': t('gateway.pagination.pageSize'),
                    value: String(size),
                    onChange: (ev) => {
                      const next = normalizePageSize(Number(ev.target.value))
                      if (next !== size) props.onPageSizeChange?.(next)
                    },
                  },
                  sizes.map((n) =>
                    h(
                      'option',
                      {
                        key: String(n),
                        value: String(n),
                      },
                      t('gateway.pagination.sizeOption', { n }),
                    ),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { className: 'tg-pager-pages' },
            stepButton('first', t('gateway.pagination.first'), '«', 1, page <= 1),
            stepButton('prev', t('gateway.pagination.prev'), '‹', page - 1, page <= 1),
            pages.map((p) =>
              h(
                'button',
                {
                  key: `p-${p}`,
                  type: 'button',
                  className: `tg-btn tg-pager-btn${p === page ? ' tg-pager-btn--current' : ' tg-btn--default'}`,
                  'aria-label': t('gateway.pagination.pageAria', { page: p }),
                  'aria-current': p === page ? 'page' : void 0,
                  disabled: props.disabled,
                  onClick: () => go(p),
                },
                String(p),
              ),
            ),
            stepButton('next', t('gateway.pagination.next'), '›', page + 1, page >= pageCount),
            stepButton('last', t('gateway.pagination.last'), '»', pageCount, page >= pageCount),
          ),
        ),
      )
    }
    var FOCUSABLE_SELECTOR =
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    /** v1.9：Modal / Drawer 共用焦点陷阱、Escape 关闭与关闭后焦点恢复（供 NVDA/VoiceOver 语义一致）。 */
    function useDialogFocus(ref, onClose) {
      const closeRef = useR(onClose)
      closeRef.current = onClose
      useE(() => {
        const previous = typeof document !== 'undefined' ? document.activeElement : null
        const node = ref.current
        const focusables = () => {
          if (!node) return []
          return Array.from(node.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
            (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
          )
        }
        const first = focusables()[0]
        if (first) first.focus()
        else if (node) node.focus()
        const onKey = (ev) => {
          if (ev.key === 'Escape') {
            ev.preventDefault()
            closeRef.current()
            return
          }
          if (ev.key !== 'Tab') return
          const list = focusables()
          if (list.length === 0) {
            ev.preventDefault()
            node?.focus()
            return
          }
          const firstEl = list[0]
          const lastEl = list[list.length - 1]
          const active = document.activeElement
          if (!(!!node && active instanceof Node && node.contains(active))) {
            ev.preventDefault()
            ;(ev.shiftKey ? lastEl : firstEl).focus()
            return
          }
          if (ev.shiftKey && (active === firstEl || active === node)) {
            ev.preventDefault()
            lastEl.focus()
          } else if (!ev.shiftKey && active === lastEl) {
            ev.preventDefault()
            firstEl.focus()
          }
        }
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('keydown', onKey)
          if (previous && typeof previous.focus === 'function') previous.focus()
        }
      }, [])
    }
    function Modal(props) {
      const ref = useR(null)
      const titleId = useId('tg-modal')
      useDialogFocus(ref, props.onClose)
      return h(
        'div',
        {
          className: 'tg-overlay',
          onMouseDown: (ev) => {
            if (ev.target === ev.currentTarget) props.onClose()
          },
        },
        h(
          'div',
          {
            className: 'tg-modal',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': props.title,
            'aria-labelledby': titleId,
            ref,
            tabIndex: -1,
          },
          h(
            'div',
            { className: 'tg-modal-head' },
            h(
              'h3',
              {
                className: 'tg-modal-title',
                id: titleId,
              },
              props.title,
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tg-iconbtn',
                'aria-label': t('gateway.action.close'),
                onClick: props.onClose,
              },
              '×',
            ),
          ),
          h('div', { className: 'tg-modal-body' }, props.children),
          props.footer ? h('div', { className: 'tg-modal-foot' }, props.footer) : null,
        ),
      )
    }
    function ConfirmModal(props) {
      const cancelRef = useR(null)
      useE(() => {
        cancelRef.current?.focus()
      }, [])
      return h(
        Modal,
        {
          title: props.title ?? t('gateway.action.confirm'),
          onClose: props.onCancel,
          footer: [
            h(
              'button',
              {
                key: 'cancel',
                type: 'button',
                ref: cancelRef,
                className: 'tg-btn tg-btn--default',
                onClick: props.onCancel,
              },
              t('gateway.action.cancel'),
            ),
            h(
              'button',
              {
                key: 'ok',
                type: 'button',
                className: `tg-btn tg-btn--${props.danger ? 'danger' : 'primary'}`,
                onClick: props.onConfirm,
              },
              props.confirmLabel ?? t('gateway.action.confirm'),
            ),
          ],
        },
        h('p', { className: 'tg-modal-message' }, props.message),
      )
    }
    function ToastHost(props) {
      return h(
        'div',
        {
          className: 'tg-toast-host',
          'aria-live': 'polite',
          'aria-atomic': 'true',
        },
        props.toast
          ? h(
              'div',
              {
                key: props.toast.id,
                className: `tg-toast tg-toast--${props.toast.kind}`,
                role: props.toast.kind === 'error' ? 'alert' : 'status',
              },
              h('span', { className: 'tg-toast-text' }, props.toast.text),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tg-iconbtn',
                  'aria-label': t('gateway.action.close'),
                  onClick: props.onClose,
                },
                '×',
              ),
            )
          : null,
      )
    }
    function Drawer(props) {
      const ref = useR(null)
      const titleId = useId('tg-drawer')
      useDialogFocus(ref, props.onClose)
      return h(
        'div',
        {
          className: 'tg-drawer-overlay',
          onMouseDown: (ev) => {
            if (ev.target === ev.currentTarget) props.onClose()
          },
        },
        h(
          'aside',
          {
            className: 'tg-drawer',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': props.title,
            'aria-labelledby': titleId,
            ref,
            tabIndex: -1,
          },
          h(
            'div',
            { className: 'tg-drawer-head' },
            h(
              'h3',
              {
                className: 'tg-drawer-title',
                id: titleId,
              },
              props.title,
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tg-iconbtn',
                'aria-label': t('gateway.action.close'),
                onClick: props.onClose,
              },
              '×',
            ),
          ),
          h('div', { className: 'tg-drawer-body' }, props.children),
        ),
      )
    }
    /**
     * 面板样式：仅使用宿主 0.3 官方语义 token（`--dsw-alias-*` / `--dsw-radius-*` / `--dsw-elevation-*`），
     * 不写死色值；中性描边 0.5px、状态描边 1px、hover 包在 `@media (hover: hover)`、胶囊配对 corner-shape: round。
     * 由 ModuleLoader `meta.stylesheets` 安装，随插件卸载/更新自动替换，不再手工创建 <style> 元素。
     */
    var PANEL_CSS = `
.tg-root { width: 100%; min-width: 0; max-width: 1200px; margin: 0 auto; padding: 16px 24px 88px; box-sizing: border-box; flex: 1 1 auto; align-self: stretch; height: 100%; max-height: 100%; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; scrollbar-gutter: stable; scrollbar-width: thin; color: var(--dsw-alias-label-primary, CanvasText); font-size: 14px; line-height: 1.5; }
.tg-root *, .tg-overlay *, .tg-drawer-overlay * { box-sizing: border-box; }
.tg-header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
.tg-title { font-size: 20px; line-height: 28px; font-weight: 600; margin: 0 8px 0 0; }
.tg-subtitle { color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; margin-right: 8px; }
.tg-spacer { flex: 1 1 auto; }
.tg-select, .tg-input, .tg-textarea { background: var(--dsw-alias-bg-layer-1, Canvas); color: var(--dsw-alias-label-primary, CanvasText); border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-md, 12px); padding: 6px 10px; font: inherit; min-height: 32px; max-width: 100%; }
.tg-textarea { min-height: 80px; resize: vertical; }
.tg-input--invalid { border-color: var(--dsw-alias-state-error-primary); border-width: 1px; }
.tg-input:focus-visible, .tg-select:focus-visible, .tg-textarea:focus-visible, .tg-btn:focus-visible, .tg-tab:focus-visible, .tg-iconbtn:focus-visible, .tg-row:focus-visible, .tg-group:focus-visible, .tg-ws-pill:focus-visible, .tg-seg-btn:focus-visible, .tg-scope summary:focus-visible, .tg-vrow:focus-visible, .tg-chip input:focus-visible, .tg-table-wrap:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.tg-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.tg-inline-note { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, GrayText); margin: 4px 0 0; }
.tg-card { background: var(--dsw-alias-card-fill, Canvas); color: var(--dsw-alias-label-primary, CanvasText); border: 0.5px solid var(--dsw-alias-border-l4, GrayText); border-radius: var(--dsw-radius-xl, 20px); padding: 14px 16px; margin-bottom: 12px; }
.tg-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.tg-card-title { font-size: 16px; line-height: 24px; font-weight: 600; margin: 0; }
.tg-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
.tg-kv { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; font-size: 13px; line-height: 20px; }
.tg-kv-k { color: var(--dsw-alias-label-tertiary, GrayText); }
.tg-kv-v { font-variant-numeric: tabular-nums; text-align: right; min-width: 0; overflow-wrap: anywhere; }
.tg-badge { display: inline-flex; align-items: center; gap: 2px; padding: 1px 8px; border-radius: 999px; corner-shape: round; font-size: 12px; line-height: 18px; border: 1px solid currentColor; white-space: normal; overflow-wrap: anywhere; text-align: left; max-width: 100%; }
.tg-badge--success { color: var(--dsw-alias-state-success-primary); }
.tg-badge--warning { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); }
.tg-badge--danger { color: var(--dsw-alias-state-error-primary); }
.tg-badge--muted { color: var(--dsw-alias-label-tertiary, GrayText); }
.tg-badge--info { color: var(--dsw-alias-state-business-primary); }
.tg-btn { border: 0.5px solid var(--dsw-alias-border-l3, GrayText); background: var(--dsw-alias-button-elevated-fill, Canvas); color: var(--dsw-alias-label-primary, CanvasText); border-radius: var(--dsw-radius-md, 12px); padding: 5px 12px; font: inherit; font-size: 13px; line-height: 20px; cursor: pointer; }
.tg-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.tg-btn--primary { background: var(--dsw-alias-button-primary-fill, AccentColor); border-color: var(--dsw-alias-button-primary-fill, AccentColor); color: var(--dsw-alias-label-on-color, AccentColorText); }
.tg-btn--danger { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); border-width: 1px; }
.tg-btn--ghost { border-color: transparent; background: transparent; }
.tg-iconbtn { border: none; background: transparent; color: inherit; font-size: 18px; line-height: 18px; cursor: pointer; padding: 4px 6px; border-radius: var(--dsw-radius-sm, 8px); }
.tg-banner { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: var(--dsw-radius-md, 12px); border: 1px solid var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); margin-bottom: 12px; background: var(--dsw-alias-bg-layer-1, Canvas); }
.tg-banner--danger { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.tg-banner--info { border: 0.5px solid var(--dsw-alias-border-l3, GrayText); color: var(--dsw-alias-label-secondary, GrayText); }
.tg-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 0.5px solid var(--dsw-alias-border-l3, GrayText); margin-bottom: 12px; }
.tg-tab { border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary, GrayText); padding: 7px 12px; font: inherit; font-size: 14px; line-height: 20px; cursor: pointer; border-radius: var(--dsw-radius-md, 12px) var(--dsw-radius-md, 12px) 0 0; }
.tg-tab[aria-selected="true"] { color: var(--dsw-alias-label-primary, CanvasText); border-bottom-color: var(--dsw-alias-state-business-primary); font-weight: 600; }
.tg-empty { padding: 24px; text-align: center; color: var(--dsw-alias-label-tertiary, GrayText); border: 1px dashed var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-lg, 16px); }
.tg-error { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); border-radius: var(--dsw-radius-md, 12px); margin-bottom: 12px; }
.tg-skeleton { height: 96px; border-radius: var(--dsw-radius-lg, 16px); background: var(--dsw-alias-bg-skeleton); animation: tg-pulse 1.4s ease-in-out infinite; }
@keyframes tg-pulse { from { opacity: 1; } to { opacity: 0.55; } }
.tg-progress { height: 8px; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-bg-skeleton); overflow: hidden; }
.tg-progress-fill { height: 100%; background: var(--dsw-alias-state-success-primary); transition: width 0.2s ease; }
.tg-progress-fill--warn { background: var(--dsw-alias-state-warn-primary); }
.tg-table { width: 100%; min-width: 720px; border-collapse: collapse; font-size: 13px; line-height: 20px; }
.tg-table th, .tg-table td { text-align: left; padding: 6px 8px; border-bottom: 0.5px solid var(--dsw-alias-border-l2, GrayText); vertical-align: top; }
.tg-table th { color: var(--dsw-alias-label-tertiary, GrayText); font-weight: 500; white-space: nowrap; }
.tg-table td { overflow-wrap: break-word; }
.tg-cell-wrap { overflow-wrap: anywhere; word-break: break-word; }
.tg-table-wrap { overflow-x: auto; max-width: 100%; overscroll-behavior-x: contain; }
.tg-pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin-top: 10px; padding-top: 8px; border-top: 0.5px solid var(--dsw-alias-border-l2, GrayText); }
.tg-pager-info { color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.tg-pager-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.tg-pager-size { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; }
.tg-pager-select { min-height: 28px; padding: 2px 6px; font-size: 12px; line-height: 18px; border-radius: var(--dsw-radius-sm, 8px); }
.tg-pager-pages { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.tg-pager-btn { min-width: 28px; justify-content: center; padding: 3px 8px; font-variant-numeric: tabular-nums; }
.tg-pager-btn--current { background: var(--dsw-alias-interactive-bg-active); border-color: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-primary, CanvasText); font-weight: 600; }
.tg-row-actions { display: flex; flex-wrap: wrap; gap: 4px; }
.tg-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
.tg-overlay, .tg-drawer-overlay { position: fixed; inset: 0; background: var(--dsw-alias-bg-mask-1); z-index: 1000; display: flex; align-items: center; justify-content: center; }
.tg-drawer-overlay { justify-content: flex-end; align-items: stretch; }
.tg-modal { background: var(--dsw-alias-bg-layer-2, Canvas); color: var(--dsw-alias-label-primary, CanvasText); border: 0; border-radius: var(--dsw-radius-panel, 28px); width: min(520px, 92vw); max-height: 86vh; display: flex; flex-direction: column; box-shadow: var(--dsw-elevation-panel, 0 8px 32px rgba(0, 0, 0, 0.2)); }
.tg-modal-head, .tg-drawer-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 0.5px solid var(--dsw-alias-border-l2, GrayText); }
.tg-modal-title, .tg-drawer-title { margin: 0; font-size: 16px; line-height: 24px; }
.tg-modal-body, .tg-drawer-body { padding: 12px 16px; overflow-y: auto; flex: 1 1 auto; }
.tg-modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 0.5px solid var(--dsw-alias-border-l2, GrayText); }
.tg-drawer { background: var(--dsw-alias-bg-layer-2, Canvas); color: var(--dsw-alias-label-primary, CanvasText); width: min(440px, 94vw); display: flex; flex-direction: column; border-left: 0.5px solid var(--dsw-alias-border-l2, GrayText); border-radius: var(--dsw-radius-panel, 28px) 0 0 var(--dsw-radius-panel, 28px); box-shadow: var(--dsw-elevation-prominent, -8px 0 24px rgba(0, 0, 0, 0.18)); }
.tg-toast-host { position: fixed; right: 16px; bottom: 16px; z-index: 1100; display: flex; flex-direction: column; gap: 8px; }
.tg-toast { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-radius: var(--dsw-radius-lg, 16px); border: 0; background: var(--dsw-alias-toast-bg, CanvasText); color: var(--dsw-alias-toast-label, Canvas); box-shadow: var(--dsw-elevation-panel, 0 4px 16px rgba(0, 0, 0, 0.16)); max-width: 420px; }
.tg-toast--success { border-left: 3px solid var(--dsw-alias-state-success-primary); }
.tg-toast--error { border-left: 3px solid var(--dsw-alias-state-error-primary); }
.tg-tabs-wrap { position: relative; }
.tg-ws-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
.tg-ws-pill { cursor: pointer; border: 0.5px solid var(--dsw-alias-border-l3, GrayText); background: var(--dsw-alias-bg-layer-1, Canvas); color: var(--dsw-alias-label-primary, CanvasText); border-radius: 999px; corner-shape: round; padding: 3px 10px; font-size: 12px; line-height: 18px; display: inline-flex; align-items: center; gap: 4px; }
.tg-ws-pill[aria-pressed="true"] { border-color: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-state-business-primary); font-weight: 600; }
.tg-scope { border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-lg, 16px); padding: 10px 14px; margin-bottom: 12px; }
.tg-scope summary { cursor: pointer; font-weight: 500; }
.tg-scope-group { margin-top: 8px; }
.tg-scope-group-title { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, GrayText); margin-bottom: 4px; }
.tg-chips { display: flex; flex-wrap: wrap; gap: 4px 10px; }
.tg-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; line-height: 18px; }
.tg-vlist { border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-lg, 16px); overflow: auto; max-height: 480px; background: var(--dsw-alias-bg-layer-1, Canvas); }
.tg-vlist-inner { position: relative; width: 100%; }
.tg-vrow { position: absolute; left: 0; right: 0; height: 36px; display: flex; align-items: center; gap: 8px; padding: 0 8px; border-bottom: 0.5px solid var(--dsw-alias-border-l2, GrayText); font-size: 13px; line-height: 20px; }
.tg-vrow--group { background: var(--dsw-alias-bg-layer-2, Canvas); font-weight: 600; gap: 6px; }
.tg-vrow--out { opacity: 0.62; }
.tg-vrow-name { flex: 1 1 160px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tg-vrow-tags { flex: 0 1 140px; color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tg-vrow-tokens { flex: 0 0 64px; text-align: right; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; }
.tg-vrow-seg { flex: 0 0 auto; display: inline-flex; border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-sm, 8px); overflow: hidden; }
.tg-seg-btn { border: none; background: transparent; color: var(--dsw-alias-label-secondary, GrayText); padding: 2px 8px; font-size: 12px; line-height: 18px; cursor: pointer; font-family: inherit; }
.tg-seg-btn + .tg-seg-btn { border-left: 0.5px solid var(--dsw-alias-border-l2, GrayText); }
.tg-seg-btn[aria-checked="true"] { background: var(--dsw-alias-interactive-bg-active); color: var(--dsw-alias-label-primary, CanvasText); font-weight: 600; }
.tg-seg-btn[aria-checked="true"][data-state="pinned"] { color: var(--dsw-alias-state-business-primary); }
.tg-seg-btn[aria-checked="true"][data-state="denied"] { color: var(--dsw-alias-state-error-primary); }
.tg-savebar { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; background: var(--dsw-alias-bg-layer-2, Canvas); border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-lg, 16px); box-shadow: var(--dsw-elevation-soft, 0 -2px 12px rgba(0, 0, 0, 0.12)); margin-top: 8px; z-index: 5; }
.tg-savebar-hint { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, GrayText); flex: 1 1 240px; }
.tg-muted { color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; }
.tg-pre { white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 18px; background: var(--dsw-alias-bg-layer-2, Canvas); border: 0.5px solid var(--dsw-alias-border-l2, GrayText); border-radius: var(--dsw-radius-sm, 8px); padding: 8px; margin: 4px 0; max-height: 260px; overflow: auto; }
.tg-list { margin: 4px 0; padding-left: 18px; font-size: 13px; line-height: 20px; }
.tg-section-title { font-size: 13px; line-height: 20px; font-weight: 600; margin: 10px 0 4px; }
.tg-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 8px 16px; }
.tg-field { display: flex; flex-direction: column; gap: 2px; font-size: 13px; line-height: 20px; }
.tg-field-label { color: var(--dsw-alias-label-secondary, GrayText); }
.tg-diff-add { color: var(--dsw-alias-state-success-primary); }
.tg-diff-del { color: var(--dsw-alias-state-error-primary); }
.tg-github-card { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 4px 8px; border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-md, 12px); color: var(--dsw-alias-label-primary, CanvasText); text-decoration: none; background: var(--dsw-alias-card-fill, var(--dsw-alias-bg-layer-1, Canvas)); box-shadow: var(--dsw-elevation-soft, 0 1px 2px rgba(0, 0, 0, 0.06)); max-width: 100%; flex: 0 1 auto; transition: background-color 0.15s ease, border-color 0.15s ease; }
.tg-github-card__icon { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; flex: 0 0 auto; border-radius: var(--dsw-radius-sm, 8px); background: var(--dsw-alias-bg-layer-2, Canvas); color: var(--dsw-alias-label-primary, CanvasText); }
.tg-github-card__text { display: flex; flex-direction: column; gap: 1px; min-width: 0; line-height: 16px; }
.tg-github-card__label { font-size: 12px; line-height: 16px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 190px; }
.tg-github-card__repo { font-size: 11px; line-height: 14px; color: var(--dsw-alias-label-tertiary, GrayText); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 190px; }
.tg-github-card__version { flex: 0 0 auto; padding: 1px 6px; border: 0.5px solid var(--dsw-alias-border-l4, GrayText); border-radius: 999px; corner-shape: round; background: var(--dsw-alias-bg-layer-2, Canvas); color: var(--dsw-alias-label-secondary, GrayText); font-size: 10px; line-height: 14px; font-weight: 600; font-variant-numeric: tabular-nums; }
.tg-github-card__arrow { display: inline-flex; flex: 0 0 auto; color: var(--dsw-alias-label-tertiary, GrayText); transition: transform 0.15s ease; }
.tg-pool-groups { display: flex; flex-direction: column; gap: 10px; }
.tg-pool-group { border: 0.5px solid var(--dsw-alias-border-l4, GrayText); border-radius: var(--dsw-radius-lg, 16px); background: var(--dsw-alias-card-fill, Canvas); overflow: hidden; }
.tg-pool-group-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; background: var(--dsw-alias-bg-layer-2, Canvas); border-bottom: 0.5px solid var(--dsw-alias-border-l4, GrayText); }
.tg-group-toggle { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; padding: 4px 6px; border: 0; border-radius: var(--dsw-radius-sm, 8px); background: transparent; color: inherit; font: inherit; cursor: pointer; text-align: left; max-width: 100%; }
.tg-pool-group-name { font-size: 14px; line-height: 20px; overflow-wrap: anywhere; }
.tg-caret { flex: 0 0 auto; transition: transform 0.15s ease; }
.tg-caret--open { transform: rotate(90deg); }
.tg-pool-group-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.tg-pool-group-badges:empty { display: none; }
.tg-pool-group-toggle > .tg-badge { flex: 0 0 auto; white-space: nowrap; overflow-wrap: normal; }
.tg-pool-group-table { max-height: 460px; overflow: auto; border: 0; border-radius: 0; margin: 0; }
.tg-pool-group-table thead th { position: sticky; top: 0; z-index: 1; background: var(--dsw-alias-card-fill, Canvas); }
.tg-pool-group-controls { gap: 4px; align-items: center; }
.tg-pool-catalog-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin: 4px 2px 8px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, GrayText); }
.tg-pool-catalog-sources { opacity: 0.85; overflow-wrap: anywhere; }
.tg-pool-group-toggle { flex: 1 1 320px; min-width: 0; align-items: flex-start; }
.tg-pool-group-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.tg-pool-group-titleline { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.tg-plugin-mark { width: 24px; height: 24px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; overflow: hidden; background: var(--dsw-alias-bg-layer-3, Canvas); border: 0.5px solid var(--dsw-alias-border-l4, GrayText); }
.tg-plugin-icon { width: 20px; height: 20px; object-fit: contain; display: block; }
.tg-plugin-monogram { font-size: 12px; line-height: 1; font-weight: 600; color: var(--dsw-alias-label-secondary, GrayText); }
.tg-plugin-package { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary, GrayText); overflow-wrap: anywhere; }
.tg-plugin-version { font-size: 11px; line-height: 16px; padding: 0 5px; border-radius: 999px; corner-shape: round; border: 0.5px solid var(--dsw-alias-border-l4, GrayText); color: var(--dsw-alias-label-secondary, GrayText); font-variant-numeric: tabular-nums; }
.tg-plugin-desc { font-size: 12px; line-height: 17px; color: var(--dsw-alias-label-secondary, GrayText); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: min(100%, 760px); }
.tg-audit-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin-bottom: 10px; }
.tg-audit-stat { border: 0.5px solid var(--dsw-alias-border-l4, GrayText); border-radius: var(--dsw-radius-md, 12px); padding: 8px 10px; background: var(--dsw-alias-bg-layer-1, Canvas); min-width: 0; }
.tg-audit-stat-k { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, GrayText); }
.tg-audit-stat-v { font-size: 16px; line-height: 22px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.tg-audit-filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; margin-bottom: 8px; }
.tg-audit-field { display: flex; flex-direction: column; gap: 2px; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-secondary, GrayText); min-width: 0; flex: 1 1 140px; }
.tg-audit-field .tg-input, .tg-audit-field .tg-select { width: 100%; }
.tg-audit-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-end; }
.tg-audit-detail { margin-top: 10px; border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-lg, 16px); padding: 10px 12px; background: var(--dsw-alias-bg-layer-1, Canvas); }
.tg-audit-detail-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.tg-audit-detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 6px 16px; font-size: 13px; line-height: 20px; }
.tg-audit-detail-k { font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-tertiary, GrayText); }
.tg-audit-detail-v { overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.tg-audit-detail-detail { margin-top: 8px; }
.tg-row--selected { outline: 1px solid var(--dsw-alias-state-business-primary); outline-offset: -1px; }
.tg-group-toggle:focus-visible, .tg-github-card:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
@media (hover: hover) {
  .tg-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-btn--primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-button-primary-fill)); }
  .tg-btn--danger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger); }
  .tg-btn--ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-iconbtn:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-tab:hover { color: var(--dsw-alias-label-primary, CanvasText); }
  .tg-ws-pill:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-vrow:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-vrow--group:hover { background: var(--dsw-alias-card-fill-hover, var(--dsw-alias-card-fill)); }
  .tg-seg-btn:hover { color: var(--dsw-alias-label-primary, CanvasText); }
  .tg-group-toggle:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-github-card:hover { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l2, GrayText); }
  .tg-github-card:hover .tg-github-card__arrow { transform: translate(1px, -1px); }
  .tg-audit-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
@media (prefers-reduced-motion: reduce) { .tg-progress-fill, .tg-skeleton, .tg-caret, .tg-github-card, .tg-github-card__arrow { transition: none; animation: none; } }
@media (max-width: 720px) {
  .tg-root { padding: 12px 12px 96px; }
  .tg-vrow-tags { display: none; }
  .tg-form-grid { grid-template-columns: 1fr; }
  .tg-card { padding: 12px; }
  .tg-title { font-size: 18px; line-height: 26px; }
  .tg-savebar { padding: 8px; }
  .tg-btn { min-height: 36px; }
  .tg-pager-btn { min-height: 36px; min-width: 36px; }
  .tg-pager-select { min-height: 36px; }
  .tg-iconbtn { min-height: 36px; min-width: 36px; }
  .tg-seg-btn { min-height: 32px; }
  .tg-group-toggle, .tg-github-card { min-height: 36px; }
  .tg-plugin-desc { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .tg-ws-pill { min-height: 36px; }
}
@media (max-width: 480px) {
  .tg-header { gap: 6px; }
  .tg-session-select, .tg-select { max-width: 100%; }
  .tg-vrow-tokens { display: none; }
  .tg-modal { width: 96vw; }
  .tg-drawer { width: 100vw; border-radius: 0; }
  .tg-pager { flex-direction: column; align-items: stretch; }
  .tg-pager-controls { justify-content: space-between; }
  .tg-pager-select { min-height: 36px; }
  .tg-toast-host { left: 8px; right: 8px; bottom: 8px; }
  .tg-toast { max-width: none; }
  .tg-github-card { padding: 4px 7px; gap: 6px; }
  .tg-github-card__icon { width: 24px; height: 24px; }
  .tg-github-card__label { max-width: 128px; }
  .tg-github-card__repo { display: none; }
  .tg-audit-field { flex: 1 1 100%; }
}
`
    function GatewayIcon(props) {
      const size = props.size ?? 16
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('path', {
          key: 'p1',
          d: 'M4 7h10M4 12h6M4 17h16',
        }),
        h('circle', {
          key: 'c1',
          cx: 18,
          cy: 7,
          r: 2.5,
        }),
        h('circle', {
          key: 'c2',
          cx: 15,
          cy: 12,
          r: 2.5,
        }),
      )
    }
    /** v1.18：GitHub 信息卡片外链箭头（内联 SVG，currentColor）。 */
    function ExternalLinkIcon(props) {
      const size = props.size ?? 14
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('path', {
          key: 'a1',
          d: 'M7 17 17 7',
        }),
        h('path', {
          key: 'a2',
          d: 'M8 7h9v9',
        }),
      )
    }
    /** v1.17：GitHub 链接卡片图标（内联 SVG，currentColor）。 */
    function GithubIcon(props) {
      const size = props.size ?? 18
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'currentColor',
          'aria-hidden': 'true',
        },
        h('path', {
          d: 'M12 2C6.48 2 2 6.58 2 12.26c0 4.54 2.87 8.39 6.84 9.75.5.09.68-.22.68-.49 0-.24-.01-.87-.01-1.71-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.49-1.11-1.49-.91-.64.07-.63.07-.63 1 .07 1.53 1.05 1.53 1.05.89 1.57 2.34 1.12 2.91.85.09-.66.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05a9.38 9.38 0 0 1 5 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.26 10.26 0 0 0 22 12.26C22 6.58 17.52 2 12 2z',
        }),
      )
    }
    // src/client/pages/Overview.ts
    /** 总览页：网关状态与能力、池统计、工作空间概况、预算仪表、稳定度。 */
    var CAP_KEYS = [
      'restrict',
      'guard',
      'preExecute',
      'toolsChange',
      'preStep',
      'getAll',
      'schemas',
      'rootRead',
      'deferLoading',
      'tokenCounter',
      'webServer',
      'workingDirectory',
      'agentPresets',
      'workspaceRegistry',
    ]
    function num(v, fallback) {
      return typeof v === 'number' && Number.isFinite(v) ? v : fallback
    }
    function OverviewPageImpl(props) {
      const { status, refreshKey } = props
      const navButton = (tab, labelKey) =>
        props.onNavigate
          ? h(
              Button,
              {
                variant: 'ghost',
                onClick: () => props.onNavigate?.(tab),
              },
              t(labelKey),
            )
          : void 0
      const [cfg, setCfg] = useS(null)
      const [cfgErr, setCfgErr] = useS(null)
      const [retryIn, setRetryIn] = useS(0)
      const [localKey, setLocalKey] = useS(0)
      const cfgSigRef = useR('')
      useE(() => {
        const ctrl = new AbortController()
        apiGet(API.config, { signal: ctrl.signal })
          .then((env) => {
            const sig = JSON.stringify(env)
            if (sig !== cfgSigRef.current) {
              cfgSigRef.current = sig
              setCfg(env)
            }
            setCfgErr(null)
          })
          .catch((err) => {
            if (!isAborted(err)) setCfgErr(errorText(err).code)
          })
        return () => ctrl.abort()
      }, [refreshKey, localKey])
      useE(() => {
        const ms = status.gateway.degradedRetryInMs
        if (!ms || ms <= 0) {
          setRetryIn(0)
          return
        }
        setRetryIn(Math.ceil(ms / 1e3))
        const timer = setInterval(() => setRetryIn((s) => (s > 0 ? s - 1 : 0)), 1e3)
        return () => clearInterval(timer)
      }, [status.gateway.degradedRetryInMs, status.gateway.degraded])
      const gw = status.gateway
      const effectiveMode = gw.effectiveMode ?? gw.mode
      const pool = status.pool
      const ws = gw.workspaces
      const session = status.session
      const rawCfg = cfg?.config ?? {}
      const maxActiveTokens = num(rawCfg.maxActiveTokens, 12e3)
      const maxActiveTools = num(rawCfg.maxActiveTools, 60)
      const tokenWarnRatio = num(rawCfg.tokenWarnRatio, 0.8)
      const tokenUsed = session?.tokenEstimate ?? 0
      const ptcBypass = Boolean(session?.ptcBypass)
      const admission =
        session?.admissionPolicy ??
        gw.admissionPolicy ??
        (rawCfg.admissionPolicy === 'legacy-cap' ? 'legacy-cap' : 'open')
      const openAdmission = admission === 'open'
      const activationSources = session?.activationSources
      const modelVisibleCount =
        session?.modelVisibleCount ?? session?.visibleCount ?? session?.activeSet.length ?? 0
      const hostExemptCount = session?.hostExemptVisibleCount ?? 0
      const effectiveTokens =
        session && !ptcBypass ? (session.budgetTokens ?? maxActiveTokens) : maxActiveTokens
      const effectiveTools =
        session && !ptcBypass ? (session.budgetTools ?? maxActiveTools) : maxActiveTools
      const budgetDynamic = !openAdmission && Boolean(session?.budgetDynamic)
      const tokenWarn =
        !openAdmission &&
        !ptcBypass &&
        effectiveTokens > 0 &&
        tokenUsed >= effectiveTokens * tokenWarnRatio
      const featureBadges = [
        ['presetAware', rawCfg.presetAwareEnabled !== false],
        ['dynamicBase', rawCfg.dynamicBaseEnabled !== false],
        ['dynamicBudget', rawCfg.dynamicBudgetEnabled !== false],
      ]
      const capItems = CAP_KEYS.map((key) =>
        h(
          'span',
          {
            key,
            className: 'tg-chip',
            title: `${key}: ${gw.capabilities[key] ? t('gateway.overview.capOn') : t('gateway.overview.capOff')}`,
          },
          h(
            Badge,
            { kind: gw.capabilities[key] ? 'success' : 'muted' },
            `${key} · ${gw.capabilities[key] ? t('gateway.overview.capOn') : t('gateway.overview.capOff')}`,
          ),
        ),
      )
      return h(
        'div',
        null,
        gw.degraded
          ? h(
              'div',
              {
                className: 'tg-banner',
                role: 'status',
              },
              h(
                'span',
                null,
                t('gateway.degraded.title', { reason: gw.degradedReason ?? 'UNKNOWN' }),
              ),
              retryIn > 0
                ? h('span', null, `· ${t('gateway.degraded.retry', { sec: retryIn })}`)
                : null,
            )
          : null,
        h(
          'div',
          { className: 'tg-grid' },
          h(
            Card,
            {
              title: t('gateway.overview.caps'),
              actions: navButton('config', 'gateway.overview.action.config'),
            },
            h(
              'div',
              { className: 'tg-kv' },
              h(
                'span',
                { className: 'tg-kv-k' },
                t('gateway.overview.version', {
                  version: gw.version,
                  api: gw.apiVersion,
                }),
              ),
            ),
            h(
              'div',
              {
                className: 'tg-row-actions',
                style: { margin: '6px 0' },
              },
              h(
                Badge,
                {
                  key: 'en',
                  kind: gw.enabled ? 'success' : 'muted',
                },
                gw.enabled ? t('gateway.state.enabled') : t('gateway.state.disabled'),
              ),
              h(
                Badge,
                {
                  key: 'mode',
                  kind: effectiveMode === 'scope-restrict' ? 'info' : 'warning',
                  title:
                    effectiveMode !== gw.mode
                      ? t('gateway.mode.fallback', { mode: t(`gateway.mode.${effectiveMode}`) })
                      : void 0,
                },
                effectiveMode !== gw.mode
                  ? `${t(`gateway.mode.${gw.mode}`)} → ${t(`gateway.mode.${effectiveMode}`)}`
                  : t(`gateway.mode.${gw.mode}`),
              ),
              h(
                Badge,
                {
                  key: 'deg',
                  kind: gw.degraded ? 'danger' : 'success',
                },
                gw.degraded ? 'degraded' : 'ok',
              ),
              h(
                Badge,
                {
                  key: 'policy',
                  kind: gw.unmanagedPolicy === 'progressive' ? 'info' : 'muted',
                },
                t(`gateway.policy.${gw.unmanagedPolicy ?? 'pass-through'}`),
              ),
              h(
                Badge,
                {
                  key: 'admission',
                  kind: openAdmission ? 'success' : 'warning',
                },
                t(`gateway.overview.admission.${admission}`),
              ),
            ),
            h(
              'div',
              {
                className: 'tg-chips',
                style: { marginTop: '8px' },
              },
              capItems,
            ),
            h(
              'div',
              {
                className: 'tg-chips',
                style: { marginTop: '6px' },
                'data-v123-features': 'true',
              },
              featureBadges.map(([key, on]) =>
                h(
                  Badge,
                  {
                    key,
                    kind: on ? 'info' : 'muted',
                  },
                  `${t(`gateway.overview.feature.${key}`)} · ${on ? t('gateway.state.enabled') : t('gateway.state.disabled')}`,
                ),
              ),
            ),
          ),
          h(
            Card,
            {
              title: t('gateway.overview.pool'),
              actions: navButton('pool', 'gateway.overview.action.pool'),
            },
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.total')),
              h('span', { className: 'tg-kv-v' }, String(pool.total)),
            ),
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.available')),
              h('span', { className: 'tg-kv-v' }, String(pool.available)),
            ),
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.managed')),
              h('span', { className: 'tg-kv-v' }, String(pool.managed)),
            ),
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.unmanaged')),
              h('span', { className: 'tg-kv-v' }, String(pool.unmanaged)),
            ),
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.pending')),
              h('span', { className: 'tg-kv-v' }, String(pool.pending)),
            ),
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.overflow')),
              h('span', { className: 'tg-kv-v' }, String(pool.capacity ?? '∞')),
            ),
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.plugins')),
              h(
                'span',
                {
                  className: 'tg-kv-v',
                  'data-pool-plugins': 'true',
                },
                String(pool.plugins ?? 0),
              ),
            ),
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.tokens')),
              h('span', { className: 'tg-kv-v' }, String(pool.tokenEstimateTotal)),
            ),
            pool.baseTokenEstimate !== void 0
              ? h(
                  'div',
                  { className: 'tg-kv' },
                  h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.baseTokens')),
                  h(
                    'span',
                    {
                      className: 'tg-kv-v',
                      'data-pool-base-tokens': 'true',
                    },
                    String(pool.baseTokenEstimate),
                  ),
                )
              : null,
            pool.estimatedTokenSaved !== void 0
              ? h(
                  'div',
                  { className: 'tg-kv' },
                  h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.saved')),
                  h(
                    'span',
                    {
                      className: 'tg-kv-v',
                      'data-pool-token-saved': 'true',
                    },
                    pool.tokenEstimateTotal > 0
                      ? `${String(pool.estimatedTokenSaved)} · ${Math.round((pool.estimatedTokenSaved / pool.tokenEstimateTotal) * 100)}%`
                      : '0',
                  ),
                )
              : null,
            pool.deferLoading !== void 0
              ? h(
                  'div',
                  { className: 'tg-kv' },
                  h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.deferLoading')),
                  h('span', { className: 'tg-kv-v' }, String(pool.deferLoading)),
                )
              : null,
            h(ProgressBar, {
              value: pool.baseTokenEstimate ?? pool.managed,
              max: Math.max(
                1,
                pool.baseTokenEstimate !== void 0 ? pool.tokenEstimateTotal : pool.total,
              ),
              label: t(
                pool.baseTokenEstimate !== void 0
                  ? 'gateway.overview.pool.visibleRatio'
                  : 'gateway.overview.pool.managed',
              ),
            }),
          ),
          h(
            Card,
            {
              title: t('gateway.overview.workspaces'),
              actions: navButton('workspaces', 'gateway.overview.action.workspaces'),
            },
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.ws.total')),
              h('span', { className: 'tg-kv-v' }, String(ws?.total ?? 0)),
            ),
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.ws.configured')),
              h('span', { className: 'tg-kv-v' }, String(ws?.configured ?? 0)),
            ),
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.ws.degraded')),
              h(
                'span',
                { className: 'tg-kv-v' },
                ws?.degraded
                  ? h(Badge, { kind: 'danger' }, ws.degraded)
                  : t('gateway.overview.ws.normal'),
              ),
            ),
            h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.ws.hostSync')),
              h(
                'span',
                {
                  className: 'tg-kv-v',
                  'data-ws-host-sync': ws?.hostSupported ? 'supported' : 'unsupported',
                },
                ws?.hostSupported
                  ? h(
                      Badge,
                      { kind: 'info' },
                      t('gateway.overview.ws.hostSynced', { count: ws.hostSynced ?? 0 }),
                    )
                  : h(Badge, { kind: 'muted' }, t('gateway.overview.ws.hostUnsupported')),
              ),
            ),
          ),
          h(
            Card,
            {
              title: t('gateway.overview.budget'),
              actions: navButton('session', 'gateway.overview.action.session'),
            },
            session
              ? [
                  h(
                    'div',
                    {
                      key: 'badges',
                      className: 'tg-row-actions',
                      style: { marginBottom: '6px' },
                    },
                    h(
                      Badge,
                      {
                        key: 'kind',
                        kind: openAdmission ? 'success' : budgetDynamic ? 'info' : 'muted',
                      },
                      openAdmission
                        ? t('gateway.overview.admission.open')
                        : budgetDynamic
                          ? t('gateway.overview.budget.dynamic')
                          : t('gateway.overview.budget.static'),
                    ),
                    !openAdmission
                      ? h(
                          Badge,
                          {
                            key: 'visible',
                            kind: 'muted',
                          },
                          t('gateway.overview.modelVisible', {
                            count: modelVisibleCount,
                            exempt: hostExemptCount,
                          }),
                        )
                      : null,
                    ptcBypass
                      ? h(
                          Badge,
                          {
                            key: 'ptc',
                            kind: 'warning',
                          },
                          t('gateway.session.ptcBypass'),
                        )
                      : null,
                    !openAdmission &&
                      !ptcBypass &&
                      session.promotedTools &&
                      session.promotedTools.length > 0
                      ? h(
                          Badge,
                          {
                            key: 'promoted',
                            kind: 'muted',
                          },
                          t('gateway.overview.budget.promoted', {
                            count: session.promotedTools.length,
                          }),
                        )
                      : null,
                  ),
                  ptcBypass
                    ? h(
                        'p',
                        {
                          key: 'ptcNote',
                          className: 'tg-muted',
                        },
                        t('gateway.overview.budget.ptcBypass'),
                      )
                    : openAdmission
                      ? h(
                          'div',
                          { key: 'openBody' },
                          h(
                            'p',
                            { key: 'line' },
                            t('gateway.overview.budget.observing', { used: tokenUsed }),
                          ),
                          h(ProgressBar, {
                            key: 'bar',
                            value: tokenUsed,
                            max: Math.max(1, pool.tokenEstimateTotal, tokenUsed),
                            warn: false,
                            label: 'tokens',
                          }),
                          h(
                            'div',
                            {
                              key: 'meta',
                              className: 'tg-kv',
                              style: { marginTop: '6px' },
                            },
                            h('span', { className: 'tg-kv-k' }, 'modelVisible'),
                            h(
                              'span',
                              { className: 'tg-kv-v' },
                              t('gateway.overview.modelVisible', {
                                count: modelVisibleCount,
                                exempt: hostExemptCount,
                              }),
                            ),
                          ),
                          activationSources
                            ? h(
                                'div',
                                {
                                  key: 'sources',
                                  className: 'tg-chips',
                                  style: { marginTop: '6px' },
                                },
                                h(
                                  Badge,
                                  {
                                    key: 'src-base',
                                    kind: 'info',
                                  },
                                  t('gateway.overview.sources.base', {
                                    count: activationSources.base,
                                  }),
                                ),
                                h(
                                  Badge,
                                  {
                                    key: 'src-manual',
                                    kind: 'info',
                                  },
                                  t('gateway.overview.sources.manual', {
                                    count: activationSources.manual,
                                  }),
                                ),
                                h(
                                  Badge,
                                  {
                                    key: 'src-feedback',
                                    kind: 'info',
                                  },
                                  t('gateway.overview.sources.feedback', {
                                    count: activationSources.feedback,
                                  }),
                                ),
                              )
                            : null,
                          session.hostExemptVisibleNames &&
                            session.hostExemptVisibleNames.length > 0
                            ? h(
                                'p',
                                {
                                  key: 'exempt',
                                  className: 'tg-inline-note',
                                },
                                `hostExempt: ${session.hostExemptVisibleNames.join(', ')}`,
                              )
                            : null,
                        )
                      : h(
                          'div',
                          { key: 'body' },
                          h(
                            'p',
                            { key: 'line' },
                            t('gateway.overview.budget.used', {
                              used: tokenUsed,
                              max: effectiveTokens,
                            }),
                          ),
                          h(ProgressBar, {
                            key: 'bar',
                            value: tokenUsed,
                            max: Math.max(1, effectiveTokens),
                            warn: tokenWarn,
                            label: 'tokens',
                          }),
                          h(
                            'div',
                            {
                              key: 'meta',
                              className: 'tg-kv',
                              style: { marginTop: '6px' },
                            },
                            h('span', { className: 'tg-kv-k' }, 'activeSet'),
                            h(
                              'span',
                              { className: 'tg-kv-v' },
                              `${session.activeSet.length} / ${effectiveTools}`,
                            ),
                          ),
                          h(
                            'p',
                            {
                              key: 'caps',
                              className: 'tg-inline-note',
                            },
                            t('gateway.overview.budget.caps', {
                              tools: effectiveTools,
                              tokens: effectiveTokens,
                              maxTools: maxActiveTools,
                              maxTokens: maxActiveTokens,
                            }),
                          ),
                          session.overBudget && !openAdmission
                            ? h(
                                'div',
                                {
                                  key: 'over',
                                  className: 'tg-banner tg-banner--danger',
                                  role: 'status',
                                },
                                t('gateway.overview.budget.over'),
                              )
                            : null,
                        ),
                ]
              : h(
                  'p',
                  {
                    key: 'empty',
                    className: 'tg-muted',
                  },
                  t('gateway.overview.budget.noData'),
                ),
            cfgErr
              ? h(
                  'div',
                  {
                    key: 'cfgerr',
                    className: 'tg-row-actions',
                  },
                  h(ErrorBox, { code: cfgErr }),
                  h(
                    Button,
                    {
                      variant: 'default',
                      onClick: () => setLocalKey((k) => k + 1),
                    },
                    t('gateway.config.retry'),
                  ),
                )
              : null,
          ),
          h(
            Card,
            {
              title: t('gateway.overview.stability'),
              actions: navButton('audit', 'gateway.overview.action.audit'),
            },
            session
              ? [
                  h(
                    'div',
                    {
                      key: 'fp',
                      className: 'tg-kv',
                    },
                    h(
                      'span',
                      { className: 'tg-kv-k' },
                      t('gateway.overview.stability.fingerprint'),
                    ),
                    h(
                      'span',
                      {
                        className: 'tg-kv-v',
                        title: session.fingerprint,
                      },
                      session.fingerprint ? session.fingerprint.slice(0, 12) : '—',
                    ),
                  ),
                  h(
                    'div',
                    {
                      key: 'st',
                      className: 'tg-kv',
                    },
                    h('span', { className: 'tg-kv-k' }, t('gateway.overview.stability.streak')),
                    h('span', { className: 'tg-kv-v' }, String(session.cacheHitStreak)),
                  ),
                  h(
                    'div',
                    {
                      key: 'ch',
                      className: 'tg-kv',
                    },
                    h('span', { className: 'tg-kv-k' }, t('gateway.overview.stability.changes')),
                    h('span', { className: 'tg-kv-v' }, String(session.fingerprintChanges)),
                  ),
                  h(
                    'div',
                    {
                      key: 'cd',
                      className: 'tg-kv',
                    },
                    h('span', { className: 'tg-kv-k' }, t('gateway.overview.stability.cooldown')),
                    h('span', { className: 'tg-kv-v' }, String(session.cooldownRemaining)),
                  ),
                ]
              : h(
                  'p',
                  {
                    key: 'none',
                    className: 'tg-muted',
                  },
                  t('gateway.overview.stability.none'),
                ),
          ),
        ),
      )
    }
    var OverviewPage = memo(OverviewPageImpl)
    // src/client/i18n/reasons.ts
    /**
     * 原因码 / 阻塞码 → 自然语言映射（集中维护，组件不得散落硬编码；括号保留原始码便于排障）。
     * 覆盖 BlockCode（04 §5）、WorkspaceConflictCode、ReasonType 与常见 GW-E-xxx。
     */
    var REASON_LABELS = {
      NOT_REGISTERED: {
        zh: '工具未注册',
        en: 'Tool not registered',
      },
      NOT_ACTIVE: {
        zh: '未在会话可见集（未解锁）',
        en: 'Not active in this session',
      },
      UNAVAILABLE: {
        zh: '工具暂不可用',
        en: 'Tool unavailable',
      },
      USER_DENIED: {
        zh: '被用户禁用',
        en: 'Denied by user',
      },
      SUSPENDED: {
        zh: '挂起中',
        en: 'Suspended',
      },
      UNMANAGED: {
        zh: '未纳管工具',
        en: 'Unmanaged tool',
      },
      WORKSPACE_DENIED: {
        zh: '工作空间策略禁止',
        en: 'Denied by workspace policy',
      },
      WORKSPACE_SCOPE_BLOCKED: {
        zh: '不在工作空间允许范围',
        en: 'Outside workspace allowed scope',
      },
      PRESET_SCOPE_BLOCKED: {
        zh: '不在当前会话预设作用域',
        en: 'Outside current session preset scope',
      },
      PTC_BYPASS: {
        zh: 'PTC 投影直通，无需激活',
        en: 'PTC projection bypass; activation not required',
      },
      MANUAL_ONLY: {
        zh: '仅允许手动解锁',
        en: 'Manual unlock only',
      },
      STEP_CAP: {
        zh: '达到单步解锁上限',
        en: 'Per-step unlock cap reached',
      },
      COOLDOWN: {
        zh: '冷却中',
        en: 'In cooldown',
      },
      BLOCKED_BY_MAX_ACTIVE: {
        zh: '达到可见工具上限',
        en: 'Max active tools reached',
      },
      BLOCKED_BY_TOKEN_BUDGET: {
        zh: '达到 token 预算上限',
        en: 'Token budget reached',
      },
      AUTO_UNLOCK_DISABLED: {
        zh: '自动解锁已关闭',
        en: 'Auto-unlock disabled',
      },
      FILTER_DISABLED: {
        zh: '筛选未启用',
        en: 'Filter disabled',
      },
      WORKSPACE_PINNED_DENIED: {
        zh: '常驻与禁止冲突',
        en: 'Pinned and denied conflict',
      },
      WORKSPACE_PINNED_OUT_OF_SCOPE: {
        zh: '常驻工具在允许范围外',
        en: 'Pinned tool is out of scope',
      },
      WORKSPACE_PINNED_UNAVAILABLE: {
        zh: '常驻工具当前不可用',
        en: 'Pinned tool is unavailable',
      },
      WORKSPACE_PINNED_OVER_BUDGET: {
        zh: 'seed 超出预算（pinned 优先，不裁剪）',
        en: 'Seed over budget (pinned kept first)',
      },
      TOOL_NOT_IN_POOL: {
        zh: '工具不在工具池',
        en: 'Tool not in pool',
      },
      session_init: {
        zh: '会话初始化',
        en: 'Session initialized',
      },
      base_union: {
        zh: '基础集合并',
        en: 'Base set union',
      },
      base_restore: {
        zh: '基础集恢复',
        en: 'Base set restored',
      },
      auto_unlock: {
        zh: '自动解锁',
        en: 'Auto unlocked',
      },
      feedback_unlock: {
        zh: '反馈解锁',
        en: 'Feedback unlocked',
      },
      manual_unlock: {
        zh: '手动解锁',
        en: 'Manually unlocked',
      },
      manual_deny: {
        zh: '手动禁用',
        en: 'Manually denied',
      },
      manual_undeny: {
        zh: '取消禁用',
        en: 'Undenied',
      },
      suspended_unavailable: {
        zh: '不可用挂起',
        en: 'Suspended as unavailable',
      },
      tool_unregistered: {
        zh: '工具注销',
        en: 'Tool unregistered',
      },
      mode_switched: {
        zh: '模式切换',
        en: 'Mode switched',
      },
      restore: {
        zh: '恢复',
        en: 'Restored',
      },
      session_evicted: {
        zh: '会话被淘汰',
        en: 'Session evicted',
      },
      workspace_seed: {
        zh: '工作空间 seed',
        en: 'Workspace seed',
      },
      workspace_reconcile: {
        zh: '按工作空间策略收敛',
        en: 'Reconciled to workspace policy',
      },
      workspace_switch: {
        zh: '切换工作空间',
        en: 'Workspace switched',
      },
      unmanaged_reconcile: {
        zh: '未纳管工具收敛',
        en: 'Unmanaged tool reconciled',
      },
      preset_reconcile: {
        zh: '按会话预设作用域收敛',
        en: 'Reconciled to preset scope',
      },
      'GW-E-301': {
        zh: '工具在当前作用域不可见',
        en: 'Tool not visible in current scope',
      },
      'GW-E-302': {
        zh: '工具暂不可用',
        en: 'Tool unavailable',
      },
      'GW-E-303': {
        zh: '工具已被用户禁用',
        en: 'Tool denied by user',
      },
      'GW-E-304': {
        zh: '工具仅允许手动解锁',
        en: 'Tool is manual-only',
      },
      'GW-E-305': {
        zh: '工具不在池中',
        en: 'Tool not in pool',
      },
      'GW-E-306': {
        zh: '禁用集合已达上限',
        en: 'Denied limit reached',
      },
      'GW-E-307': {
        zh: '工具被工作空间策略禁止',
        en: 'Denied by workspace policy',
      },
      'GW-E-308': {
        zh: '工具不在工作空间允许范围',
        en: 'Outside workspace allowed scope',
      },
      'GW-E-309': {
        zh: '工作空间策略超出上限',
        en: 'Workspace policy limit reached',
      },
      'GW-E-401': {
        zh: '已达可见工具上限，请先禁用其他工具或调高上限',
        en: 'Max active tools reached',
      },
      'GW-E-402': {
        zh: '已达 token 预算上限',
        en: 'Token budget reached',
      },
      'GW-E-403': {
        zh: '已达单步解锁上限',
        en: 'Per-step unlock cap reached',
      },
      'GW-E-404': {
        zh: '工具处于冷却期',
        en: 'Tool in cooldown',
      },
      'GW-E-501': {
        zh: '策略计算异常',
        en: 'Policy evaluation failed',
      },
      'GW-E-502': {
        zh: '工具池重建失败',
        en: 'Pool rebuild failed',
      },
      'GW-E-503': {
        zh: '网关已降级',
        en: 'Gateway degraded',
      },
      'GW-E-504': {
        zh: '会话不存在或已失效',
        en: 'Session not found',
      },
      'GW-E-601': {
        zh: '请求或配置非法',
        en: 'Invalid request or config',
      },
      'GW-E-602': {
        zh: '请求体过大',
        en: 'Body too large',
      },
      'GW-E-603': {
        zh: '方法不允许',
        en: 'Method not allowed',
      },
      'GW-E-604': {
        zh: '网关服务暂不可用',
        en: 'Gateway service unavailable',
      },
      'GW-E-605': {
        zh: '配置版本冲突',
        en: 'Config revision conflict',
      },
      'GW-E-606': {
        zh: '请求来源不允许',
        en: 'Origin not allowed',
      },
      'GW-E-607': {
        zh: '请求过于频繁',
        en: 'Rate limited',
      },
      'GW-E-608': {
        zh: 'Content-Type 必须为 application/json',
        en: 'Content-Type must be application/json',
      },
      'GW-E-609': {
        zh: '工作空间版本冲突',
        en: 'Workspace revision conflict',
      },
      'GW-E-610': {
        zh: '工作空间策略不合法',
        en: 'Workspace policy invalid',
      },
      'GW-E-611': {
        zh: '无法写入存储目录，未保存任何更改',
        en: 'Workspace store degraded; nothing saved',
      },
      'GW-E-612': {
        zh: '工作空间索引不存在',
        en: 'Workspace index not found',
      },
    }
    /** 本地化原因码；已知码保留原始码：`冷却中（COOLDOWN）`；未知码原样返回。 */
    function reasonLabel(code) {
      const label = REASON_LABELS[code]
      if (!label) return code
      return `${getLocale() === 'en' ? label.en : label.zh}（${code}）`
    }
    // src/shared/limits.ts
    /**
     * 配置范围与实体上限的单一事实来源（v1.25，纯常量、零依赖）。
     * - 服务端 `src/config.ts` 校验与客户端 `src/client/pages/Config.ts` 表单 min/max 共用本表，杜绝两端漂移；
     * - v1.25：工具相关列表上限改为「动态扩容 + 高安全护栏」：运行期按当前池规模自动扩容（见动态极限函数），
     *   常量仅作为存储/内存保护的最终护栏，避免 310+ 工具宿主被 64/128/256 等旧固定上限截断；
     * - `PROFILE_MAX_PINNED` / `PROFILE_MAX_DENIED` 仅作为持久化校验的最终护栏，不再直接等于生效上限。
     */
    var PROFILE_MAX_PINNED = 4096
    var PROFILE_MAX_DENIED = 4096
    var SCOPE_MAX_TOOLS = 4096
    var CONFIG_LIMITS = {
      baseToolsMax: 100,
      /** 0 = 不设上限（默认）；正数 = 软容量下限，实际容量自动扩容到当前工具数，永不截断。 */
      maxPoolTools: {
        min: 0,
        max: 1e5,
      },
      maxBaseTools: {
        min: 0,
        max: 100,
      },
      maxActiveTools: {
        min: 1,
        max: 200,
      },
      maxActiveTokens: {
        min: 500,
        max: 1e5,
      },
      maxUnlockPerStep: {
        min: 1,
        max: 10,
      },
      tokenWarnRatio: {
        min: 0.5,
        max: 1,
      },
      /** v1.22：会话内工具调用次数达到阈值后自动晋升为基础常驻工具。 */
      promoteAfterCalls: {
        min: 2,
        max: 50,
      },
      /** v1.22：动态预算相对当前基础集的保留余量比例（工具数次余量至少 4 个、Token 余量至少 1200）。 */
      dynamicBudgetReserveRatio: {
        min: 0.1,
        max: 2,
      },
      autoUnlockThreshold: {
        min: 0.5,
        max: 1,
      },
      unlockCooldownSteps: {
        min: 0,
        max: 10,
      },
      debounceMs: {
        min: 50,
        max: 2e3,
      },
      maxSessions: {
        min: 8,
        max: 1024,
      },
      audit: {
        retentionDays: {
          min: 1,
          max: 90,
        },
        maxEntries: {
          min: 100,
          max: 1e4,
        },
      },
      metrics: {
        stepBufferSize: {
          min: 100,
          max: 1e4,
        },
        churnWarnPer20Steps: {
          min: 1,
          max: 20,
        },
      },
      workspace: {
        maxWorkspaces: {
          min: 1,
          max: 256,
        },
        maxPinnedTools: {
          min: 1,
          max: 1024,
        },
        maxDeniedTools: {
          min: 16,
          max: 4096,
        },
        autoPull: {
          minCalls: {
            min: 1,
            max: 50,
          },
          minSessions: {
            min: 2,
            max: 20,
          },
          windowDays: {
            min: 7,
            max: 30,
          },
          cooldownDays: {
            min: 1,
            max: 30,
          },
          maxPerWeek: {
            min: 0,
            max: 10,
          },
          /** 0 表示不启用闲置降级；正数须落在 14..90。 */
          idleDemoteDays: {
            min: 0,
            max: 90,
            minPositive: 14,
          },
        },
      },
    }
    // src/client/pages/Workspaces.ts
    /**
     * 工作空间页（v1.3/v1.4）：选择器、继承/自定义、按插件分组三态矩阵（虚拟滚动 + 全键盘）、
     * scope 折叠区、自动拉取建议、本地同构预览（v1.9：150ms 去抖服务端预览 + 本地回退）、粘性保存栏、409/611 处理、草稿期间暂停轮询。
     */
    var DEFAULT_LIMITS = {
      maxPinned: 32,
      maxDenied: PROFILE_MAX_DENIED,
      maxActiveTools: 60,
      maxActiveTokens: 12e3,
      maxBaseTools: 24,
      allowEmptyBase: true,
      baseTools: [],
      applyMode: 'next-session',
    }
    var ROW_H = 36
    var VIEWPORT_H = 480
    function cmpStr(a, b) {
      return a < b ? -1 : a > b ? 1 : 0
    }
    function emptyScope() {
      return {
        restrict: false,
        allowPlugins: [],
        allowTools: [],
        allowTags: [],
      }
    }
    function cloneDraft(d) {
      return {
        mode: d.mode,
        scope: {
          restrict: d.scope.restrict,
          allowPlugins: [...d.scope.allowPlugins],
          allowTools: [...d.scope.allowTools],
          allowTags: [...d.scope.allowTags],
        },
        pinned: [...d.pinned],
        denied: [...d.denied],
        autoPullMode: d.autoPullMode,
      }
    }
    function draftFromDetail(d) {
      const saved = d.saved
      const scopeSrc = saved?.scope ?? d.scope
      const scope = scopeSrc
        ? {
            restrict: scopeSrc.restrict === true,
            allowPlugins: [...(scopeSrc.allowPlugins ?? [])],
            allowTools: [...(scopeSrc.allowTools ?? [])],
            allowTags: [...(scopeSrc.allowTags ?? [])],
          }
        : emptyScope()
      return {
        mode: d.mode,
        scope,
        pinned: saved
          ? [...saved.pinned]
          : d.tools.filter((x) => x.state === 'pinned').map((x) => x.name),
        denied: saved
          ? [...saved.denied]
          : d.tools.filter((x) => x.state === 'denied').map((x) => x.name),
        autoPullMode: d.autoPull.mode,
      }
    }
    function symDiff(a, b) {
      const setA = new Set(a)
      const setB = new Set(b)
      const out = []
      for (const x of setA) if (!setB.has(x)) out.push(x)
      for (const x of setB) if (!setA.has(x)) out.push(x)
      return out
    }
    function countChanges(base, draft) {
      if (!base || !draft) return 0
      let n = 0
      if (base.mode !== draft.mode) n += 1
      if (base.autoPullMode !== draft.autoPullMode) n += 1
      if (JSON.stringify(base.scope) !== JSON.stringify(draft.scope)) n += 1
      n += symDiff(base.pinned, draft.pinned).length + symDiff(base.denied, draft.denied).length
      return n
    }
    function normalizeScope(s) {
      const uniq = (arr) => Array.from(new Set(arr)).sort()
      return {
        restrict: s.restrict,
        allowPlugins: uniq(s.allowPlugins),
        allowTools: uniq(s.allowTools),
        allowTags: uniq(s.allowTags),
      }
    }
    function patchFromDraft(d) {
      return {
        mode: d.mode,
        scope: normalizeScope(d.scope),
        pinned: d.pinned.filter((n) => !d.denied.includes(n)),
        denied: d.denied.filter((n) => !d.pinned.includes(n)),
        autoPull: { mode: d.autoPullMode },
      }
    }
    function inDraftScope(tool, scope) {
      if (!scope.restrict) return true
      if (scope.allowTools.includes(tool.name)) return true
      if (tool.pluginId !== null && scope.allowPlugins.includes(tool.pluginId)) return true
      return tool.tags.some((tag) => scope.allowTags.includes(tag))
    }
    /**
     * 与网关 workspace/view.ts + policy/base.ts 同构的本地预览（纯函数，不落盘）。
     * v1.10：对齐 denied 排除、resolveBase（显式顺序 + hint 候选 + 截断 + allowEmptyBase 兜底）与预算语义。
     */
    function computePreview(detail, draft, limits) {
      const tools = detail.tools
      const byName = new Map(tools.map((x) => [x.name, x]))
      const active = draft.mode === 'custom'
      const effScope = active ? draft.scope : emptyScope()
      const denied = new Set(active ? draft.denied : [])
      const conflicts = []
      const allowedNames = /* @__PURE__ */ new Set()
      for (const tool of tools) {
        if (!tool.available) continue
        if (active && denied.has(tool.name)) continue
        if (!inDraftScope(tool, effScope)) continue
        allowedNames.add(tool.name)
      }
      const pinnedEff = []
      if (active)
        for (const name of draft.pinned) {
          const tool = byName.get(name)
          if (!tool) {
            conflicts.push({
              tool: name,
              code: 'TOOL_NOT_IN_POOL',
            })
            continue
          }
          if (denied.has(name)) {
            conflicts.push({
              tool: name,
              code: 'WORKSPACE_PINNED_DENIED',
            })
            continue
          }
          if (!inDraftScope(tool, effScope)) {
            conflicts.push({
              tool: name,
              code: 'WORKSPACE_PINNED_OUT_OF_SCOPE',
            })
            continue
          }
          if (!tool.available) {
            conflicts.push({
              tool: name,
              code: 'WORKSPACE_PINNED_UNAVAILABLE',
            })
            continue
          }
          if (!pinnedEff.includes(name)) pinnedEff.push(name)
        }
      const baseSet = tools
        .filter((tool) => tool.baseCandidate === true && tool.available)
        .map((tool) => tool.name)
      const seen = new Set(pinnedEff)
      const seed = [...pinnedEff]
      for (const name of baseSet) {
        if (seen.has(name)) continue
        if (!allowedNames.has(name)) continue
        seed.push(name)
        seen.add(name)
      }
      const baseCount = seed.length - pinnedEff.length
      const seedTokens = seed.reduce((sum, name) => sum + (byName.get(name)?.tokens ?? 0), 0)
      const allTokens = tools.reduce((sum, tool) => sum + (tool.tokens ?? 0), 0)
      if (seed.length > limits.maxActiveTools || seedTokens > limits.maxActiveTokens)
        conflicts.push({
          tool: '*',
          code: 'WORKSPACE_PINNED_OVER_BUDGET',
        })
      const eligibleCount = Math.max(0, allowedNames.size - pinnedEff.length - baseCount)
      let unmatched = {
        plugins: [],
        tools: [],
        tags: [],
      }
      if (active && draft.scope.restrict) {
        const pluginIds = /* @__PURE__ */ new Set()
        const tags = /* @__PURE__ */ new Set()
        for (const tool of tools) {
          if (tool.pluginId) pluginIds.add(tool.pluginId)
          for (const tag of tool.tags) tags.add(tag)
        }
        const uniq = (arr) => Array.from(new Set(arr))
        unmatched = {
          plugins: uniq(draft.scope.allowPlugins).filter((p) => !pluginIds.has(p)),
          tools: uniq(draft.scope.allowTools).filter((n) => !byName.has(n)),
          tags: uniq(draft.scope.allowTags).filter((tag) => !tags.has(tag)),
        }
      }
      const deniedCount = active
        ? tools.filter((tool) => denied.has(tool.name) && tool.available).length
        : 0
      return {
        pinnedCount: pinnedEff.length,
        deniedCount,
        eligibleCount,
        seedCount: seed.length,
        seedTokens,
        allTokens,
        savedRatio: allTokens > 0 ? Math.round((1 - seedTokens / allTokens) * 1e3) / 1e3 : 0,
        conflicts,
        unmatched,
      }
    }
    function groupStateOf(tools, draft) {
      if (tools.length === 0) return 'eligible'
      let pinned = 0
      let denied = 0
      for (const tool of tools)
        if (draft.denied.includes(tool.name)) denied += 1
        else if (draft.pinned.includes(tool.name)) pinned += 1
      if (pinned === tools.length) return 'pinned'
      if (denied === tools.length) return 'denied'
      if (pinned === 0 && denied === 0) return 'eligible'
      return 'mixed'
    }
    function stateOf(name, draft) {
      if (draft.denied.includes(name)) return 'denied'
      if (draft.pinned.includes(name)) return 'pinned'
      return 'eligible'
    }
    function draftDiff(base, draft) {
      const out = []
      const push = (field, a, b) => {
        const sa = JSON.stringify(a)
        const sb = JSON.stringify(b)
        if (sa !== sb)
          out.push({
            field,
            before: sa,
            after: sb,
          })
      }
      push('mode', base.mode, draft.mode)
      push('scope', base.scope, draft.scope)
      push('pinned', base.pinned, draft.pinned)
      push('denied', base.denied, draft.denied)
      push('autoPull.mode', base.autoPullMode, draft.autoPullMode)
      return out
    }
    function WorkspacesPageImpl(props) {
      const [list, setList] = useS(null)
      const [hostSync, setHostSync] = useS(null)
      const [listErr, setListErr] = useS(null)
      const [selected, setSelected] = useS('')
      const [detail, setDetail] = useS(null)
      const [detailErr, setDetailErr] = useS(null)
      const [detailLoading, setDetailLoading] = useS(false)
      const [draft, setDraft] = useS(null)
      const [baseline, setBaseline] = useS(null)
      const [baselineRev, setBaselineRev] = useS(0)
      const [conflict, setConflict] = useS(null)
      const [saving, setSaving] = useS(false)
      const [busySug, setBusySug] = useS(null)
      const [localKey, setLocalKey] = useS(0)
      const [limits, setLimits] = useS(DEFAULT_LIMITS)
      const [pendingSwitch, setPendingSwitch] = useS(null)
      const [confirmDelete, setConfirmDelete] = useS(false)
      const [focusIdx, setFocusIdx] = useS(0)
      const [scrollTop, setScrollTop] = useS(0)
      const [followFocus, setFollowFocus] = useS(true)
      const [serverPreview, setServerPreview] = useS(null)
      const listRef = useR(null)
      const loadedRef = useR(false)
      const savingRef = useR(false)
      const busySugRef = useR(false)
      const listSigRef = useR('')
      const detailSigRef = useR('')
      const detailRef = useR(null)
      detailRef.current = detail
      const conflictRef = useR(false)
      conflictRef.current = conflict !== null
      const dirty = useM(
        () =>
          draft !== null && baseline !== null && JSON.stringify(draft) !== JSON.stringify(baseline),
        [draft, baseline],
      )
      const dirtyRef = useR(dirty)
      dirtyRef.current = dirty
      const selectedRef = useR(selected)
      selectedRef.current = selected
      const changes = useM(() => countChanges(baseline, draft), [baseline, draft])
      useE(() => {
        const ctrl = new AbortController()
        apiGet(API.config, { signal: ctrl.signal })
          .then((env) => {
            const c = env.config
            const w = typeof c.workspace === 'object' && c.workspace !== null ? c.workspace : {}
            const n = (v, fb) => (typeof v === 'number' && Number.isFinite(v) ? v : fb)
            setLimits({
              maxPinned: Math.min(
                n(w.maxPinnedTools, DEFAULT_LIMITS.maxPinned),
                PROFILE_MAX_PINNED,
              ),
              maxDenied: Math.min(
                n(w.maxDeniedTools, DEFAULT_LIMITS.maxDenied),
                PROFILE_MAX_DENIED,
              ),
              maxActiveTools: n(c.maxActiveTools, DEFAULT_LIMITS.maxActiveTools),
              maxActiveTokens: n(c.maxActiveTokens, DEFAULT_LIMITS.maxActiveTokens),
              maxBaseTools: n(c.maxBaseTools, DEFAULT_LIMITS.maxBaseTools),
              allowEmptyBase:
                typeof c.allowEmptyBase === 'boolean'
                  ? c.allowEmptyBase
                  : DEFAULT_LIMITS.allowEmptyBase,
              baseTools: Array.isArray(c.baseTools)
                ? c.baseTools.filter((v) => typeof v === 'string')
                : [],
              applyMode: w.applyMode === 'immediate' ? 'immediate' : 'next-session',
            })
          })
          .catch(() => void 0)
        return () => ctrl.abort()
      }, [])
      useE(() => {
        if (dirtyRef.current && loadedRef.current) return
        const ctrl = new AbortController()
        apiGet(API.workspaces, { signal: ctrl.signal })
          .then((res) => {
            loadedRef.current = true
            const workspaces = res.workspaces ?? []
            const sig = JSON.stringify(res)
            if (sig !== listSigRef.current) {
              listSigRef.current = sig
              setList(workspaces)
              setHostSync(
                res.hostSync ?? {
                  supported: false,
                  synced: 0,
                },
              )
            }
            setListErr(null)
            setSelected((prev) => {
              if (prev !== '' && workspaces.some((w) => w.index === prev)) return prev
              const cur = props.status.session?.workspace?.index ?? ''
              if (cur !== '' && workspaces.some((w) => w.index === cur)) return cur
              return workspaces[0]?.index ?? ''
            })
          })
          .catch((err) => {
            if (!isAborted(err)) setListErr(errorText(err).code)
          })
        return () => ctrl.abort()
      }, [props.refreshKey, localKey])
      useE(() => {
        if (selected === '') {
          setDetail(null)
          setDraft(null)
          setBaseline(null)
          return
        }
        if ((dirtyRef.current || conflictRef.current) && draft !== null) return
        const ctrl = new AbortController()
        const hadCurrent = detailRef.current !== null && detailRef.current.index === selected
        if (!hadCurrent) setDetailLoading(true)
        apiGet(workspacePath(selected), { signal: ctrl.signal })
          .then((d) => {
            if (dirtyRef.current) return
            const sig = JSON.stringify(d)
            if (hadCurrent && sig === detailSigRef.current) {
              setDetailErr(null)
              return
            }
            detailSigRef.current = sig
            setDetail(d)
            setDetailErr(null)
            const base = draftFromDetail(d)
            setBaseline(base)
            setBaselineRev(d.revision)
            setDraft(d.configured ? cloneDraft(base) : null)
          })
          .catch((err) => {
            if (!isAborted(err)) setDetailErr(errorText(err).code)
          })
          .finally(() => {
            if (!hadCurrent) setDetailLoading(false)
          })
        return () => ctrl.abort()
      }, [selected, props.refreshKey, localKey])
      useE(() => {
        if (!dirty) return
        const handler = (ev) => {
          ev.preventDefault()
          ev.returnValue = ''
        }
        window.addEventListener('beforeunload', handler)
        return () => window.removeEventListener('beforeunload', handler)
      }, [dirty])
      const applyDetail = (d) => {
        detailSigRef.current = JSON.stringify(d)
        setDetail(d)
        setDetailErr(null)
        const base = draftFromDetail(d)
        setBaseline(base)
        setBaselineRev(d.revision)
        setDraft(d.configured ? cloneDraft(base) : null)
        setConflict(null)
        setFocusIdx(0)
        setScrollTop(0)
        setFollowFocus(true)
      }
      const validateDraft = (d) => {
        if (d.mode !== 'custom') return true
        const s = d.scope
        if (s.restrict && s.allowPlugins.length + s.allowTools.length + s.allowTags.length === 0) {
          props.notify('error', t('gateway.ws.scope.invalid'))
          return false
        }
        if (d.pinned.length > limits.maxPinned) {
          props.notify('error', t('gateway.ws.pinnedLimit', { max: limits.maxPinned }))
          return false
        }
        if (d.denied.length > limits.maxDenied) {
          props.notify('error', t('gateway.ws.deniedLimit', { max: limits.maxDenied }))
          return false
        }
        if (d.pinned.some((n) => d.denied.includes(n))) {
          props.notify('error', reasonLabel('WORKSPACE_PINNED_DENIED'))
          return false
        }
        return true
      }
      const save = () => {
        if (!draft || !detail || savingRef.current || conflict !== null) return
        if (!validateDraft(draft)) return
        savingRef.current = true
        setSaving(true)
        const idx = detail.index
        const body = patchFromDraft(draft)
        apiWrite('PUT', workspacePath(idx), body, { ifMatch: baselineRev })
          .then((d) => {
            if (selectedRef.current === idx) applyDetail(d)
            props.notify('success', t('gateway.ws.save.done'))
            setLocalKey((k) => k + 1)
          })
          .catch((err) => {
            const { code } = errorText(err)
            if (code === 'GW-E-609') {
              apiGet(workspacePath(idx), { force: true })
                .then((latest) =>
                  setConflict({
                    latest,
                    showDiff: false,
                  }),
                )
                .catch(() =>
                  setConflict({
                    latest: null,
                    showDiff: false,
                  }),
                )
              return
            }
            props.notify('error', `${t('gateway.ws.save.failed', { code })} · ${reasonLabel(code)}`)
          })
          .finally(() => {
            savingRef.current = false
            setSaving(false)
          })
      }
      const saveRef = useR(save)
      saveRef.current = save
      useE(() => {
        const onKey = (ev) => {
          if (
            (ev.ctrlKey || ev.metaKey) &&
            ev.key.toLowerCase() === 's' &&
            dirty &&
            !saving &&
            conflict === null
          ) {
            ev.preventDefault()
            saveRef.current()
          }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [dirty, saving, conflict])
      const switchTo = (idx) => {
        setConflict(null)
        setDetail(null)
        setDraft(null)
        setBaseline(null)
        setFocusIdx(0)
        setScrollTop(0)
        setFollowFocus(true)
        setSelected(idx)
      }
      const requestSwitch = (idx) => {
        if (savingRef.current || idx === selected) return
        if (dirty) setPendingSwitch(idx)
        else switchTo(idx)
      }
      const startConfigure = () => {
        if (!detail) return
        const base = draftFromDetail(detail)
        setBaseline(base)
        setBaselineRev(detail.revision)
        setDraft({
          ...cloneDraft(base),
          mode: 'custom',
        })
      }
      const deleteWorkspace = () => {
        if (!detail || savingRef.current) return
        setConfirmDelete(false)
        savingRef.current = true
        setSaving(true)
        const idx = detail.index
        apiWrite('DELETE', workspacePath(idx), void 0, { ifMatch: baselineRev })
          .then(() => {
            props.notify('success', t('gateway.ws.delete.done'))
            setDraft(null)
            setBaseline(null)
            setConflict(null)
            apiGet(workspacePath(idx), { force: true })
              .then((d) => applyDetail(d))
              .catch(() => void 0)
            setLocalKey((k) => k + 1)
          })
          .catch((err) => props.notify('error', reasonLabel(errorText(err).code)))
          .finally(() => {
            savingRef.current = false
            setSaving(false)
          })
      }
      const loadLatest = () => {
        if (!detail) return
        const idx = detail.index
        const apply = (d) => {
          applyDetail(d)
          if (!d.configured) setLocalKey((k) => k + 1)
        }
        if (conflict?.latest) apply(conflict.latest)
        else
          apiGet(workspacePath(idx), { force: true })
            .then(apply)
            .catch((err) => props.notify('error', reasonLabel(errorText(err).code)))
      }
      const actSuggestion = (tool, action) => {
        if (!detail || dirty || savingRef.current || busySugRef.current) return
        busySugRef.current = true
        setBusySug(`${action}:${tool}`)
        apiWrite(
          'POST',
          `${workspacePath(detail.index)}/suggestions`,
          {
            tool,
            action,
          },
          { ifMatch: baselineRev },
        )
          .then((d) => {
            applyDetail(d)
            props.notify(
              'success',
              action === 'accept'
                ? t('gateway.ws.suggestion.accepted')
                : t('gateway.ws.suggestion.dismissed'),
            )
            setLocalKey((k) => k + 1)
          })
          .catch((err) => props.notify('error', reasonLabel(errorText(err).code)))
          .finally(() => {
            busySugRef.current = false
            setBusySug(null)
          })
      }
      const setToolState = (name, target) => {
        setDraft((prev) => {
          if (!prev || stateOf(name, prev) === target) return prev
          let pinned = prev.pinned.filter((n) => n !== name)
          let denied = prev.denied.filter((n) => n !== name)
          if (target === 'pinned') {
            if (pinned.length >= limits.maxPinned) {
              props.notify('error', t('gateway.ws.pinnedLimit', { max: limits.maxPinned }))
              return prev
            }
            pinned = [...pinned, name]
          } else if (target === 'denied') {
            if (denied.length >= limits.maxDenied) {
              props.notify('error', t('gateway.ws.deniedLimit', { max: limits.maxDenied }))
              return prev
            }
            denied = [...denied, name]
          }
          return {
            ...prev,
            pinned,
            denied,
          }
        })
      }
      const cycleTool = (name, dir) => {
        const d = draft
        if (!d) return
        const order = ['eligible', 'pinned', 'denied']
        const next = order[(order.indexOf(stateOf(name, d)) + dir + order.length) % order.length]
        setToolState(name, next)
      }
      const tools = detail?.tools ?? []
      const grouped = useM(() => {
        const map = /* @__PURE__ */ new Map()
        for (const tool of tools) {
          const key = tool.pluginId ?? ''
          const arr = map.get(key)
          if (arr) arr.push(tool)
          else map.set(key, [tool])
        }
        return Array.from(map.entries())
          .sort((a, b) => cmpStr(a[0] === '' ? '￿' : a[0], b[0] === '' ? '￿' : b[0]))
          .map(([plugin, items]) => ({
            plugin,
            tools: items.sort((a, b) => cmpStr(a.name, b.name)),
          }))
      }, [tools])
      const pluginIds = useM(() => {
        const set = /* @__PURE__ */ new Set()
        for (const tool of tools) if (tool.pluginId) set.add(tool.pluginId)
        return Array.from(set).sort()
      }, [tools])
      const allTags = useM(() => Array.from(new Set(tools.flatMap((x) => x.tags))).sort(), [tools])
      const allToolNames = useM(() => tools.map((x) => x.name).sort(), [tools])
      const cycleGroup = (plugin) => {
        const groupTools = grouped.find((g) => g.plugin === plugin)?.tools ?? []
        const names = groupTools.map((x) => x.name)
        setDraft((prev) => {
          if (!prev || names.length === 0) return prev
          const cur = groupStateOf(groupTools, prev)
          const target = cur === 'eligible' ? 'pinned' : cur === 'pinned' ? 'denied' : 'eligible'
          let pinned = prev.pinned.filter((n) => !names.includes(n))
          let denied = prev.denied.filter((n) => !names.includes(n))
          if (target === 'pinned') {
            if (pinned.length + names.length > limits.maxPinned) {
              props.notify('error', t('gateway.ws.pinnedLimit', { max: limits.maxPinned }))
              return prev
            }
            pinned = [...pinned, ...names]
          } else if (target === 'denied') {
            if (denied.length + names.length > limits.maxDenied) {
              props.notify('error', t('gateway.ws.deniedLimit', { max: limits.maxDenied }))
              return prev
            }
            denied = [...denied, ...names]
          }
          return {
            ...prev,
            pinned,
            denied,
          }
        })
      }
      const SCOPE_CAPS = {
        allowPlugins: 512,
        allowTools: SCOPE_MAX_TOOLS,
        allowTags: 256,
      }
      const SCOPE_KINDS = {
        allowPlugins: 'plugins',
        allowTools: 'tools',
        allowTags: 'tags',
      }
      const toggleScope = (field, value) => {
        setDraft((prev) => {
          if (!prev) return prev
          const cur = prev.scope[field]
          if (!cur.includes(value)) {
            const cap = SCOPE_CAPS[field]
            if (cur.length >= cap) {
              props.notify(
                'error',
                t('gateway.ws.scope.limit', {
                  kind: t(`gateway.ws.scope.kind.${SCOPE_KINDS[field]}`),
                  max: cap,
                }),
              )
              return prev
            }
          }
          const next = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value]
          return {
            ...prev,
            scope: {
              ...prev.scope,
              [field]: next,
            },
          }
        })
      }
      const rows = useM(() => {
        const out = []
        for (const g of grouped) {
          out.push({
            kind: 'group',
            plugin: g.plugin,
            groupSize: g.tools.length,
          })
          for (const tool of g.tools)
            out.push({
              kind: 'tool',
              plugin: g.plugin,
              groupSize: g.tools.length,
              tool,
            })
        }
        return out
      }, [grouped])
      const previewKey = useM(
        () => (detail && draft && dirty ? JSON.stringify(patchFromDraft(draft)) : ''),
        [detail, draft, dirty],
      )
      const detailIndex = detail?.index ?? ''
      useE(() => {
        if (detailIndex === '' || previewKey === '' || !draft) return
        let cancelled = false
        const ctrl = new AbortController()
        const timer = setTimeout(() => {
          apiPreviewWorkspace(detailIndex, patchFromDraft(draft), { signal: ctrl.signal })
            .then((data) => {
              if (!cancelled)
                setServerPreview({
                  key: previewKey,
                  data,
                })
            })
            .catch((err) => {
              if (!cancelled && !isAborted(err)) setServerPreview(null)
            })
        }, 150)
        return () => {
          cancelled = true
          clearTimeout(timer)
          ctrl.abort()
        }
      }, [previewKey, detailIndex])
      const localPreview = useM(() => {
        if (!detail) return null
        if (!draft || !dirty) return detail.preview
        return computePreview(detail, draft, limits)
      }, [detail, draft, limits, dirty])
      const preview =
        serverPreview !== null && serverPreview.key === previewKey
          ? serverPreview.data
          : localPreview
      const visibleCount = Math.ceil(VIEWPORT_H / ROW_H) + 10
      const maxStart = Math.max(0, rows.length - visibleCount)
      const baseStart = Math.max(0, Math.min(Math.floor(scrollTop / ROW_H) - 5, maxStart))
      const start = followFocus ? Math.max(0, Math.min(focusIdx - 3, maxStart)) : baseStart
      const end = Math.min(rows.length, start + visibleCount)
      useE(() => {
        if (!followFocus) return
        const el = listRef.current?.querySelector(`[data-row-index="${focusIdx}"]`)
        if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
        if (
          el &&
          typeof document !== 'undefined' &&
          document.activeElement !== el &&
          typeof el.focus === 'function'
        ) {
          const list = listRef.current
          if (list && list.contains(document.activeElement)) el.focus()
        }
      }, [focusIdx, followFocus])
      const onListKeyDown = (ev) => {
        if (rows.length === 0 || draft === null) return
        if (ev.key === 'ArrowDown') {
          ev.preventDefault()
          setFollowFocus(true)
          setFocusIdx((i) => Math.min(rows.length - 1, i + 1))
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault()
          setFollowFocus(true)
          setFocusIdx((i) => Math.max(0, i - 1))
        } else if (ev.key === ' ' || ev.key === 'Enter') {
          const row = rows[focusIdx]
          if (!row) return
          ev.preventDefault()
          if (draft.mode !== 'custom') return
          if (row.kind === 'group') cycleGroup(row.plugin)
          else if (row.tool) cycleTool(row.tool.name, ev.shiftKey ? -1 : 1)
        }
      }
      const degraded = props.status.gateway.workspaces?.degraded ?? null
      const currentSessionWs = props.status.session?.workspace?.index ?? ''
      const editing = draft !== null
      const listArea =
        list === null && listErr === null
          ? h(Skeleton, { cards: 2 })
          : listErr
            ? h(ErrorBox, {
                code: listErr,
                onRetry: () => setLocalKey((k) => k + 1),
              })
            : (list ?? []).length === 0
              ? h(Empty, { text: t('gateway.ws.none') })
              : h(
                  'div',
                  {
                    className: 'tg-ws-toolbar',
                    role: 'group',
                    'aria-label': t('gateway.tab.workspaces'),
                  },
                  (list ?? []).map((w) =>
                    h(
                      'button',
                      {
                        key: w.index,
                        type: 'button',
                        className: 'tg-ws-pill',
                        'aria-pressed': w.index === selected,
                        title: w.hostWorkspace
                          ? `${w.hostWorkspace.title} · ${w.pathTail}`
                          : w.pathTail,
                        onClick: () => requestSwitch(w.index),
                      },
                      h(
                        'span',
                        null,
                        `${w.index} · ${w.hostWorkspace?.title || w.pathTail || '—'}`,
                      ),
                      h(
                        Badge,
                        { kind: w.configured ? 'success' : 'muted' },
                        w.configured ? t('gateway.ws.configured') : t('gateway.ws.unconfigured'),
                      ),
                      w.hostWorkspace
                        ? h(
                            Badge,
                            {
                              kind: 'info',
                              title: t('gateway.ws.hostWorkspaceTitle', {
                                id: w.hostWorkspace.id,
                                sessions: w.hostWorkspace.sessionCount,
                              }),
                            },
                            t('gateway.ws.hostWorkspace'),
                          )
                        : null,
                      w.sessionCount > 0
                        ? h(
                            Badge,
                            { kind: 'muted' },
                            t('gateway.ws.sessionCount', { count: w.sessionCount }),
                          )
                        : null,
                      currentSessionWs === w.index
                        ? h(Badge, { kind: 'info' }, t('gateway.ws.current'))
                        : null,
                      w.pendingSuggestions > 0
                        ? h(Badge, { kind: 'info' }, `+${w.pendingSuggestions}`)
                        : null,
                    ),
                  ),
                  hostSync
                    ? h(
                        'span',
                        {
                          className: 'tg-muted tg-ws-hostsync',
                          'data-ws-hostsync': hostSync.supported ? 'supported' : 'unsupported',
                        },
                        hostSync.supported
                          ? t('gateway.ws.hostSync.supported', { count: hostSync.synced })
                          : t('gateway.ws.hostSync.unsupported'),
                      )
                    : null,
                )
      let editor = null
      if (selected !== '' && detailErr)
        editor = h(ErrorBox, {
          code: detailErr,
          onRetry: () => setLocalKey((k) => k + 1),
        })
      else if (selected !== '' && detail === null && detailLoading)
        editor = h(Skeleton, { cards: 3 })
      else if (selected !== '' && detail && !editing)
        editor = [
          h(
            Card,
            {
              key: 'empty',
              title: `${detail.index} · ${detail.displayName || detail.pathTail}`,
            },
            detail.hostWorkspace
              ? h(
                  'p',
                  {
                    className: 'tg-inline-note',
                    'data-ws-host-detail': 'true',
                  },
                  t('gateway.ws.hostWorkspaceDetail', {
                    title: detail.hostWorkspace.title,
                    sessions: detail.hostWorkspace.sessionCount,
                  }),
                )
              : null,
            h(
              Empty,
              { text: t('gateway.ws.empty') },
              h(
                'div',
                { style: { marginTop: '8px' } },
                h(
                  Button,
                  {
                    variant: 'primary',
                    onClick: startConfigure,
                  },
                  t('gateway.action.configure'),
                ),
              ),
            ),
          ),
        ]
      else if (selected !== '' && detail && draft) {
        const d = draft
        const conflictBlock = conflict
          ? h(
              'div',
              {
                key: 'conflict',
                className: 'tg-banner',
                role: 'alert',
              },
              h(
                'div',
                null,
                h('div', null, t('gateway.ws.conflict')),
                conflict.showDiff && conflict.latest && baseline
                  ? h(
                      'div',
                      { className: 'tg-pre' },
                      draftDiff(draftFromDetail(conflict.latest), d)
                        .map((x) => `${x.field}: ${x.before} → ${x.after}`)
                        .join('\n') || t('gateway.common.none'),
                    )
                  : null,
                h(
                  'div',
                  {
                    className: 'tg-row-actions',
                    style: { marginTop: '4px' },
                  },
                  h(
                    Button,
                    {
                      variant: 'primary',
                      onClick: loadLatest,
                    },
                    t('gateway.ws.conflict.load'),
                  ),
                  h(
                    Button,
                    {
                      variant: 'default',
                      disabled: !conflict.latest,
                      onClick: () =>
                        setConflict((c) =>
                          c
                            ? {
                                ...c,
                                showDiff: !c.showDiff,
                              }
                            : c,
                        ),
                    },
                    conflict.showDiff
                      ? t('gateway.ws.conflict.hideDiff')
                      : t('gateway.ws.conflict.diff'),
                  ),
                ),
              ),
            )
          : null
        const scopePlugins = Array.from(
          /* @__PURE__ */ new Set([...pluginIds, ...d.scope.allowPlugins]),
        ).sort()
        const scopeTools = Array.from(
          /* @__PURE__ */ new Set([...allToolNames, ...d.scope.allowTools]),
        ).sort()
        const scopeTags = Array.from(
          /* @__PURE__ */ new Set([...allTags, ...d.scope.allowTags]),
        ).sort()
        const pluginSet = new Set(pluginIds)
        const toolSet = new Set(allToolNames)
        const tagSet = new Set(allTags)
        const scopeChip = (value, matched) => [
          h('span', { key: 'v' }, value),
          matched
            ? null
            : h(
                'span',
                { key: 'u' },
                ' ',
                h(Badge, { kind: 'warning' }, t('gateway.ws.scope.unmatched')),
              ),
        ]
        const scopeBlock = h(
          'details',
          {
            key: 'scope',
            className: 'tg-scope',
            open: d.scope.restrict,
          },
          h('summary', null, t('gateway.ws.scope')),
          h(
            'label',
            { className: 'tg-chip' },
            h('input', {
              type: 'checkbox',
              checked: d.scope.restrict,
              onChange: (ev) =>
                setDraft((prev) =>
                  prev
                    ? {
                        ...prev,
                        scope: {
                          ...prev.scope,
                          restrict: ev.target.checked,
                        },
                      }
                    : prev,
                ),
            }),
            t('gateway.ws.scope.restrict'),
          ),
          d.scope.restrict &&
            d.scope.allowPlugins.length + d.scope.allowTools.length + d.scope.allowTags.length === 0
            ? h(
                'p',
                {
                  className: 'tg-error',
                  role: 'alert',
                },
                t('gateway.ws.scope.invalid'),
              )
            : null,
          h(
            'div',
            { className: 'tg-scope-group' },
            h('div', { className: 'tg-scope-group-title' }, t('gateway.ws.scope.plugins')),
            h(
              'div',
              { className: 'tg-chips' },
              scopePlugins.map((id) =>
                h(
                  'label',
                  {
                    key: id,
                    className: 'tg-chip',
                  },
                  h('input', {
                    type: 'checkbox',
                    checked: d.scope.allowPlugins.includes(id),
                    onChange: () => toggleScope('allowPlugins', id),
                  }),
                  ...scopeChip(id, pluginSet.has(id)),
                ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'tg-scope-group' },
            h('div', { className: 'tg-scope-group-title' }, t('gateway.ws.scope.tools')),
            h(
              'div',
              {
                className: 'tg-chips',
                style: {
                  maxHeight: '120px',
                  overflow: 'auto',
                },
              },
              scopeTools.map((n) =>
                h(
                  'label',
                  {
                    key: n,
                    className: 'tg-chip',
                  },
                  h('input', {
                    type: 'checkbox',
                    checked: d.scope.allowTools.includes(n),
                    onChange: () => toggleScope('allowTools', n),
                  }),
                  ...scopeChip(n, toolSet.has(n)),
                ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'tg-scope-group' },
            h('div', { className: 'tg-scope-group-title' }, t('gateway.ws.scope.tags')),
            h(
              'div',
              { className: 'tg-chips' },
              scopeTags.map((tag) =>
                h(
                  'label',
                  {
                    key: tag,
                    className: 'tg-chip',
                  },
                  h('input', {
                    type: 'checkbox',
                    checked: d.scope.allowTags.includes(tag),
                    onChange: () => toggleScope('allowTags', tag),
                  }),
                  ...scopeChip(tag, tagSet.has(tag)),
                ),
              ),
            ),
          ),
        )
        const renderRow = (row, i) => {
          const style = { top: `${i * ROW_H}px` }
          if (row.kind === 'group') {
            const gs = groupStateOf(grouped.find((g) => g.plugin === row.plugin)?.tools ?? [], d)
            const checked = gs === 'mixed' ? 'mixed' : gs === 'eligible' ? 'false' : 'true'
            const label = row.plugin === '' ? t('gateway.ws.groupNone') : row.plugin
            return h(
              'div',
              {
                key: `g:${row.plugin}`,
                className: 'tg-vrow tg-vrow--group',
                role: 'row',
                'data-row-index': i,
                tabIndex: i === focusIdx ? 0 : -1,
                onFocus: () => {
                  setFocusIdx(i)
                  setFollowFocus(true)
                },
                style,
              },
              h(
                'button',
                {
                  type: 'button',
                  role: 'checkbox',
                  'aria-checked': checked,
                  'aria-label': `${label} · ${gs === 'mixed' ? t('gateway.ws.state.mixed') : t(`gateway.ws.state.${gs}`)}`,
                  className: 'tg-seg-btn',
                  disabled: d.mode !== 'custom',
                  onClick: (ev) => {
                    ev.stopPropagation()
                    if (d.mode === 'custom') cycleGroup(row.plugin)
                  },
                },
                gs === 'mixed' ? '◐' : gs === 'eligible' ? '☐' : gs === 'pinned' ? '▣' : '⊘',
              ),
              h(
                'span',
                { className: 'tg-vrow-name' },
                t('gateway.ws.group', {
                  plugin: label,
                  count: row.groupSize,
                }),
              ),
              h(
                'span',
                { className: 'tg-muted' },
                gs === 'mixed' ? t('gateway.ws.state.mixed') : t(`gateway.ws.state.${gs}`),
              ),
            )
          }
          const tool = row.tool
          const st = stateOf(tool.name, d)
          const seg = (target, text) =>
            h(
              'button',
              {
                key: target,
                type: 'button',
                role: 'radio',
                'aria-checked': st === target ? 'true' : 'false',
                'data-state': target,
                tabIndex: -1,
                className: 'tg-seg-btn',
                disabled: d.mode !== 'custom',
                onClick: (ev) => {
                  ev.stopPropagation()
                  if (d.mode !== 'custom') return
                  setFollowFocus(true)
                  setFocusIdx(i)
                  setToolState(tool.name, target)
                },
              },
              text,
            )
          const showSuggestion = tool.suggestion !== void 0 && d.autoPullMode !== 'off'
          return h(
            'div',
            {
              key: `t:${tool.name}`,
              className: `tg-vrow${tool.eligibleByScope ? '' : ' tg-vrow--out'}`,
              role: 'row',
              'data-row-index': i,
              tabIndex: i === focusIdx ? 0 : -1,
              onFocus: () => {
                setFocusIdx(i)
                setFollowFocus(true)
              },
              style,
            },
            h(
              'span',
              {
                className: 'tg-vrow-name',
                title: tool.name,
              },
              tool.name,
              tool.managed
                ? null
                : h(
                    'span',
                    {
                      key: 'um',
                      className: 'tg-muted',
                      title: tool.inferred ? t('gateway.pool.inferredTitle') : void 0,
                    },
                    ` · ${t(tool.inferred ? 'gateway.pool.inferred' : 'gateway.pool.unmanaged')}`,
                  ),
              tool.eligibleByScope
                ? null
                : h(
                    'span',
                    {
                      key: 'os',
                      title: t('gateway.ws.outOfScope'),
                    },
                    ' ',
                    h(Badge, { kind: 'warning' }, t('gateway.ws.outOfScope')),
                  ),
              tool.available
                ? null
                : h(
                    'span',
                    { key: 'na' },
                    ' ',
                    h(Badge, { kind: 'danger' }, t('gateway.ws.unavailable')),
                  ),
            ),
            showSuggestion && tool.suggestion
              ? h(
                  'span',
                  {
                    className: 'tg-chips',
                    style: { flex: '0 1 auto' },
                  },
                  h(
                    'span',
                    {
                      key: 'sg',
                      className: 'tg-badge tg-badge--info',
                    },
                    t('gateway.ws.suggestion', {
                      sessions: tool.suggestion.sessions,
                      calls: tool.suggestion.calls,
                    }),
                  ),
                  h(
                    'button',
                    {
                      key: 'acc',
                      type: 'button',
                      className: 'tg-btn tg-btn--ghost',
                      disabled: dirty || saving || busySug !== null,
                      title: dirty ? t('gateway.ws.save.paused') : void 0,
                      onClick: (ev) => {
                        ev.stopPropagation()
                        actSuggestion(tool.name, 'accept')
                      },
                    },
                    t('gateway.action.accept'),
                  ),
                  h(
                    'button',
                    {
                      key: 'dis',
                      type: 'button',
                      className: 'tg-btn tg-btn--ghost',
                      disabled: dirty || saving || busySug !== null,
                      title: dirty ? t('gateway.ws.save.paused') : void 0,
                      onClick: (ev) => {
                        ev.stopPropagation()
                        actSuggestion(tool.name, 'dismiss')
                      },
                    },
                    t('gateway.action.dismiss'),
                  ),
                )
              : null,
            h(
              'span',
              {
                className: 'tg-vrow-tags',
                title: tool.tags.join(', '),
              },
              tool.tags.join(', '),
            ),
            h(
              'span',
              { className: 'tg-vrow-tokens' },
              tool.tokens === null ? '—' : String(tool.tokens),
            ),
            h(
              'span',
              {
                className: 'tg-vrow-seg',
                role: 'radiogroup',
                'aria-label': tool.name,
              },
              seg('eligible', t('gateway.ws.state.eligible')),
              seg('pinned', t('gateway.ws.state.pinned')),
              seg('denied', t('gateway.ws.state.denied')),
            ),
          )
        }
        const windowRows = []
        for (let i = start; i < end; i += 1) {
          const row = rows[i]
          if (row) windowRows.push(renderRow(row, i))
        }
        const conflictsView =
          preview && preview.conflicts.length > 0
            ? h(
                'ul',
                {
                  key: 'cf',
                  className: 'tg-list',
                },
                preview.conflicts.map((c, i) =>
                  h('li', { key: `${c.tool}-${c.code}-${i}` }, `${c.tool}：${reasonLabel(c.code)}`),
                ),
              )
            : null
        const conflictHint =
          preview && preview.conflicts.some((c) => c.code === 'WORKSPACE_PINNED_OVER_BUDGET')
            ? h(
                'p',
                {
                  key: 'ob',
                  className: 'tg-error',
                },
                t('gateway.ws.preview.overBudget'),
              )
            : null
        const unmatchedList = preview?.unmatched
          ? [...preview.unmatched.plugins, ...preview.unmatched.tools, ...preview.unmatched.tags]
          : []
        editor = [
          degraded
            ? h(
                'div',
                {
                  key: 'deg',
                  className: 'tg-banner',
                  role: 'status',
                },
                t(`gateway.wsDegraded.${degraded}`),
              )
            : null,
          conflictBlock,
          h(
            Card,
            {
              key: 'head',
              title: `${detail.index} · ${detail.displayName || detail.pathTail}`,
              actions: h(
                'div',
                { className: 'tg-row-actions' },
                props.onNavigate
                  ? h(
                      Button,
                      {
                        key: 'pool',
                        variant: 'ghost',
                        onClick: () => props.onNavigate?.('pool'),
                      },
                      t('gateway.session.openPool'),
                    )
                  : null,
                props.onNavigate
                  ? h(
                      Button,
                      {
                        key: 'session',
                        variant: 'ghost',
                        onClick: () => props.onNavigate?.('session'),
                      },
                      t('gateway.overview.action.session'),
                    )
                  : null,
                dirty
                  ? h(
                      Badge,
                      {
                        key: 'paused',
                        kind: 'warning',
                      },
                      t('gateway.ws.save.paused'),
                    )
                  : null,
                h(
                  Button,
                  {
                    key: 'del',
                    variant: 'ghost',
                    disabled: saving,
                    onClick: () => setConfirmDelete(true),
                  },
                  t('gateway.action.restoreInherit'),
                ),
              ),
            },
            h(
              'div',
              {
                className: 'tg-ws-toolbar',
                role: 'group',
                'aria-label': t('gateway.ws.modeLabel'),
              },
              h('span', { className: 'tg-muted' }, t('gateway.ws.modeLabel')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tg-ws-pill',
                  'aria-pressed': d.mode === 'custom',
                  onClick: () =>
                    setDraft((prev) =>
                      prev && prev.mode !== 'custom'
                        ? {
                            ...prev,
                            mode: 'custom',
                          }
                        : prev,
                    ),
                },
                t('gateway.ws.custom'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tg-ws-pill',
                  'aria-pressed': d.mode === 'inherit',
                  onClick: () =>
                    setDraft((prev) =>
                      prev && prev.mode !== 'inherit'
                        ? {
                            ...prev,
                            mode: 'inherit',
                          }
                        : prev,
                    ),
                },
                t('gateway.ws.inherit'),
              ),
              d.mode === 'inherit'
                ? h('span', { className: 'tg-muted' }, t('gateway.ws.modeInheritNote'))
                : null,
            ),
            d.mode === 'custom'
              ? h(
                  'div',
                  { className: 'tg-ws-toolbar' },
                  h('span', { className: 'tg-muted' }, t('gateway.ws.autoPull.label')),
                  h(
                    'select',
                    {
                      className: 'tg-select',
                      'aria-label': t('gateway.ws.autoPull.label'),
                      value: d.autoPullMode,
                      onChange: (ev) =>
                        setDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                autoPullMode: ev.target.value,
                              }
                            : prev,
                        ),
                    },
                    h('option', { value: 'off' }, t('gateway.ws.autoPull.off')),
                    h('option', { value: 'suggest' }, t('gateway.ws.autoPull.suggest')),
                    h('option', { value: 'auto' }, t('gateway.ws.autoPull.auto')),
                  ),
                  d.autoPullMode === 'auto'
                    ? h(
                        'span',
                        { className: 'tg-muted' },
                        t('gateway.ws.autoPull.autoNote', {
                          max: detail.autoPull.effective.maxPerWeek,
                        }),
                      )
                    : null,
                )
              : null,
            d.mode === 'custom' ? scopeBlock : null,
            h(
              'div',
              {
                className: 'tg-muted',
                style: { marginBottom: '6px' },
              },
              t('gateway.ws.kbHint'),
            ),
            rows.length === 0
              ? h(Empty, { text: t('gateway.pool.empty') })
              : h(
                  'div',
                  {
                    className: 'tg-vlist',
                    ref: listRef,
                    role: 'grid',
                    'aria-label': t('gateway.ws.col.name'),
                    'aria-rowcount': rows.length,
                    tabIndex: -1,
                    onScroll: (ev) => {
                      setScrollTop(ev.currentTarget.scrollTop)
                      setFollowFocus(false)
                    },
                    onKeyDown: onListKeyDown,
                  },
                  h(
                    'div',
                    {
                      className: 'tg-vlist-inner',
                      style: { height: `${rows.length * ROW_H}px` },
                    },
                    windowRows,
                  ),
                ),
          ),
          h(
            Card,
            {
              key: 'preview',
              title: t('gateway.ws.preview'),
            },
            preview
              ? [
                  h(
                    'p',
                    { key: 'sum' },
                    `${t('gateway.ws.preview.summary', {
                      pinned: preview.pinnedCount,
                      denied: preview.deniedCount,
                      eligible: preview.eligibleCount,
                    })} · ${t('gateway.ws.preview.seed', {
                      tools: preview.seedCount ?? preview.pinnedCount,
                      tokens: preview.seedTokens,
                      ratio: Math.round(preview.savedRatio * 100),
                    })}`,
                  ),
                  conflictHint,
                  conflictsView,
                  h(
                    'p',
                    {
                      key: 'um',
                      className: 'tg-muted',
                    },
                    unmatchedList.length > 0
                      ? t('gateway.ws.preview.unmatched', { list: unmatchedList.join(', ') })
                      : t('gateway.ws.preview.unmatchedEmpty'),
                  ),
                ]
              : null,
          ),
          dirty
            ? h(
                'div',
                {
                  key: 'savebar',
                  className: 'tg-savebar',
                },
                h(
                  Button,
                  {
                    variant: 'primary',
                    disabled: saving || conflict !== null,
                    onClick: save,
                  },
                  t('gateway.ws.save', { n: changes }),
                ),
                h(
                  Button,
                  {
                    variant: 'default',
                    disabled: saving,
                    onClick: () => {
                      if (baseline) setDraft(cloneDraft(baseline))
                      setConflict(null)
                    },
                  },
                  t('gateway.action.cancel'),
                ),
                h(
                  'span',
                  { className: 'tg-savebar-hint' },
                  limits.applyMode === 'immediate'
                    ? t('gateway.ws.save.hintImmediate')
                    : t('gateway.ws.save.hint'),
                ),
              )
            : null,
        ]
      }
      return h(
        'div',
        null,
        listArea,
        degraded
          ? h(
              'div',
              {
                className: 'tg-banner',
                role: 'status',
              },
              t(`gateway.wsDegraded.${degraded}`),
            )
          : null,
        editor,
        pendingSwitch !== null
          ? h(ConfirmModal, {
              message: t('gateway.ws.switch.confirm'),
              danger: true,
              onCancel: () => setPendingSwitch(null),
              onConfirm: () => {
                const target = pendingSwitch
                setPendingSwitch(null)
                switchTo(target)
              },
            })
          : null,
        confirmDelete
          ? h(ConfirmModal, {
              message: t('gateway.ws.delete.confirm'),
              danger: true,
              confirmLabel: t('gateway.action.restoreInherit'),
              onCancel: () => setConfirmDelete(false),
              onConfirm: deleteWorkspace,
            })
          : null,
      )
    }
    var WorkspacesPage = memo(WorkspacesPageImpl)
    // src/client/drawer.ts
    /** 解释抽屉：固定顺序 状态 → 原因链 → 下一步建议 → 操作按钮（UX-2 / 14 §3.3）。 */
    function ExplainDrawer(props) {
      const ex = props.explain
      let body
      if (props.loading && !ex) body = h(Skeleton, { cards: 2 })
      else if (props.error) body = h(ErrorBox, { code: props.error })
      else if (ex) {
        const stateKind =
          ex.state === 'active'
            ? 'success'
            : ex.state === 'denied'
              ? 'danger'
              : ex.state === 'suspended'
                ? 'warning'
                : 'muted'
        const stateText = t(`gateway.pool.state.${ex.state === 'unknown' ? 'absent' : ex.state}`)
        body = [
          h(
            'div',
            {
              key: 'state',
              className: 'tg-section',
            },
            h('h4', { className: 'tg-section-title' }, t('gateway.explain.state')),
            h(
              'div',
              { className: 'tg-row-actions' },
              h(
                Badge,
                {
                  key: 's',
                  kind: stateKind,
                },
                `${stateText}（${ex.state}）`,
              ),
              h(
                Badge,
                {
                  key: 'p',
                  kind: ex.inPool ? 'success' : 'muted',
                },
                `${t('gateway.explain.inPool')}: ${ex.inPool ? t('gateway.common.yes') : t('gateway.common.no')}`,
              ),
              h(
                Badge,
                {
                  key: 'm',
                  kind: ex.managed ? 'success' : 'muted',
                },
                `${t('gateway.explain.managed')}: ${ex.managed ? t('gateway.common.yes') : t('gateway.common.no')}`,
              ),
              h(
                Badge,
                {
                  key: 'b',
                  kind: ex.baseCandidate ? 'info' : 'muted',
                },
                `${t('gateway.explain.baseCandidate')}: ${ex.baseCandidate ? t('gateway.common.yes') : t('gateway.common.no')}`,
              ),
            ),
          ),
          h(
            'div',
            {
              key: 'chain',
              className: 'tg-section',
            },
            h('h4', { className: 'tg-section-title' }, t('gateway.explain.chain')),
            h(
              'ul',
              { className: 'tg-list' },
              ex.unlock
                ? h(
                    'li',
                    { key: 'u' },
                    `${t('gateway.explain.rank', { rank: ex.unlock.triggerRank })} · ${t('gateway.explain.score', { score: ex.unlock.score.toFixed(2) })}`,
                  )
                : h(
                    'li',
                    {
                      key: 'u-none',
                      className: 'tg-muted',
                    },
                    t('gateway.common.none'),
                  ),
              ...(ex.unlock?.signals ?? []).map((sig, i) =>
                h(
                  'li',
                  { key: `sig-${i}` },
                  `${t('gateway.explain.signals')}: ${sig.kind} (+${sig.weight})`,
                ),
              ),
              ex.blocked
                ? h(
                    'li',
                    { key: 'blocked' },
                    `${t('gateway.explain.blocked')}: ${reasonLabel(ex.blocked.code)}`,
                  )
                : null,
            ),
          ),
          h(
            'div',
            {
              key: 'next',
              className: 'tg-section',
            },
            h('h4', { className: 'tg-section-title' }, t('gateway.explain.next')),
            h('p', { className: 'tg-muted' }, ex.nextStepHint),
          ),
          h(
            'div',
            {
              key: 'actions',
              className: 'tg-section',
            },
            h('h4', { className: 'tg-section-title' }, t('gateway.explain.actions')),
            h(
              'div',
              { className: 'tg-row-actions' },
              props.actions.map((a, i) =>
                h(
                  Button,
                  {
                    key: `a-${i}`,
                    variant: a.variant ?? 'default',
                    onClick: a.onClick,
                  },
                  a.label,
                ),
              ),
            ),
          ),
        ]
      } else body = h('p', { className: 'tg-muted' }, t('gateway.common.none'))
      return h(
        Drawer,
        {
          title: t('gateway.explain.title', { tool: props.tool }),
          onClose: props.onClose,
        },
        body,
      )
    }
    // src/client/pool-groups.ts
    var UNOWNED_GROUP_KEY = '__unowned__'
    function cmpName(a, b) {
      return a < b ? -1 : a > b ? 1 : 0
    }
    function toPluginMap(input) {
      if (!input) return /* @__PURE__ */ new Map()
      if (input instanceof Map) return input
      const map = /* @__PURE__ */ new Map()
      for (const plugin of input)
        if (plugin && typeof plugin.pluginId === 'string' && plugin.pluginId.length > 0)
          map.set(plugin.pluginId, plugin)
      return map
    }
    /** 按 pluginId 分组；空 pluginId 归入未归属组并排在最后，组内与组间按名称稳定排序。 */
    function buildPoolGroups(entries, plugins) {
      const pluginMap = toPluginMap(plugins)
      const map = /* @__PURE__ */ new Map()
      for (const entry of entries) {
        const pluginId =
          typeof entry.pluginId === 'string' && entry.pluginId.trim().length > 0
            ? entry.pluginId.trim()
            : null
        const key = pluginId ?? '__unowned__'
        let group = map.get(key)
        if (!group) {
          group = {
            key,
            pluginId,
            entries: [],
            counts: {
              active: 0,
              suspended: 0,
              denied: 0,
              absent: 0,
              manual: 0,
            },
            availableCount: 0,
            managedCount: 0,
          }
          if (pluginId !== null) {
            const plugin = pluginMap.get(pluginId)
            if (plugin) group.plugin = plugin
          }
          map.set(key, group)
        }
        group.entries.push(entry)
        group.counts[entry.state] += 1
        if (entry.available) group.availableCount += 1
        if (entry.managed) group.managedCount += 1
      }
      const groups = [...map.values()]
      for (const g of groups) g.entries.sort((a, b) => cmpName(a.name, b.name))
      groups.sort((a, b) => {
        if (a.pluginId === null && b.pluginId === null) return 0
        if (a.pluginId === null) return 1
        if (b.pluginId === null) return -1
        return cmpName(a.pluginId, b.pluginId)
      })
      return groups
    }
    function filterPoolEntries(entries, plugins, options = {}) {
      const pluginMap = toPluginMap(plugins)
      const state = (options.state ?? '').trim()
      const pluginKey = (options.pluginKey ?? '').trim()
      const needle = (options.q ?? '').trim().toLowerCase().slice(0, 100)
      return entries.filter((entry) => {
        if (state !== '' && entry.state !== state) return false
        if (pluginKey !== '') {
          if (pluginKey === '__unowned__') {
            if (typeof entry.pluginId === 'string' && entry.pluginId.trim().length > 0) return false
          } else if (entry.pluginId !== pluginKey) return false
        }
        if (needle === '') return true
        if (entry.name.toLowerCase().includes(needle)) return true
        if (typeof entry.pluginId === 'string' && entry.pluginId.toLowerCase().includes(needle))
          return true
        if (entry.tags.some((tag) => tag.toLowerCase().includes(needle))) return true
        const plugin =
          typeof entry.pluginId === 'string' ? pluginMap.get(entry.pluginId.trim()) : void 0
        if (!plugin) return false
        if (plugin.title.zh?.toLowerCase().includes(needle)) return true
        if (plugin.title.en?.toLowerCase().includes(needle)) return true
        if (plugin.description?.zh?.toLowerCase().includes(needle)) return true
        if (plugin.description?.en?.toLowerCase().includes(needle)) return true
        if (plugin.version?.toLowerCase().includes(needle)) return true
        return false
      })
    }
    // src/client/pages/Pool.ts
    /** 工具池页：搜索 / 状态筛选 / 按插件分组收纳 / 分页 / 行操作（解锁、禁用、取消禁用、为什么、审计联动）。 */
    var STATE_ORDER = ['active', 'manual', 'suspended', 'denied', 'absent']
    function stateKind(state) {
      if (state === 'active') return 'success'
      if (state === 'suspended') return 'warning'
      if (state === 'denied') return 'danger'
      if (state === 'manual') return 'info'
      return 'muted'
    }
    function localizedPluginText(text, locale) {
      if (!text) return ''
      return (locale === 'en' ? (text.en ?? text.zh) : (text.zh ?? text.en)) ?? ''
    }
    function pluginTitle(plugin, fallback, locale) {
      return localizedPluginText(plugin?.title, locale) || fallback
    }
    function originKind(origin) {
      if (origin === 'official') return 'info'
      if (origin === 'installed') return 'success'
      if (origin === 'preset') return 'muted'
      return 'warning'
    }
    function PoolPageImpl(props) {
      const [entries, setEntries] = useS(null)
      const [plugins, setPlugins] = useS(null)
      const [error, setError] = useS(null)
      const [q, setQ] = useS('')
      const [stateFilter, setStateFilter] = useS('')
      const [pluginFilter, setPluginFilter] = useS('')
      const [collapsed, setCollapsed] = useS({})
      const [page, setPage] = useS(1)
      const [pageSize, setPageSize] = useS(20)
      const [localKey, setLocalKey] = useS(0)
      const [busy, setBusy] = useS(null)
      const [confirm, setConfirm] = useS(null)
      const [drawer, setDrawer] = useS(null)
      const requestSeq = useR(0)
      const explainCtrlRef = useR(null)
      const busyRef = useR(false)
      const rowRefs = useR(/* @__PURE__ */ new Map())
      const entriesSigRef = useR('')
      const pluginsSigRef = useR('')
      useE(() => {
        const ctrl = new AbortController()
        const params = new URLSearchParams({ limit: '500' })
        if (props.sessionIdx !== '') params.set('session', props.sessionIdx)
        apiGet(`${API.pool}?${params.toString()}`, { signal: ctrl.signal })
          .then((list) => {
            const sig = JSON.stringify(list)
            if (sig !== entriesSigRef.current) {
              entriesSigRef.current = sig
              setEntries(list)
            }
            setError(null)
          })
          .catch((err) => {
            if (!isAborted(err)) setError(errorText(err).code)
          })
        apiGet(`${API.poolPlugins}?${params.toString()}`, { signal: ctrl.signal })
          .then((env) => {
            const sig = JSON.stringify(env)
            if (sig !== pluginsSigRef.current) {
              pluginsSigRef.current = sig
              setPlugins(env)
            }
          })
          .catch((err) => {
            if (!isAborted(err)) {
              if (pluginsSigRef.current !== '') {
                pluginsSigRef.current = ''
                setPlugins(null)
              }
            }
          })
        return () => ctrl.abort()
      }, [props.refreshKey, props.sessionIdx, localKey])
      const pluginMap = useM(() => {
        const map = /* @__PURE__ */ new Map()
        for (const p of plugins?.plugins ?? []) map.set(p.pluginId, p)
        return map
      }, [plugins])
      const filtered = useM(() => {
        return filterPoolEntries(entries ?? [], pluginMap, {
          q,
          state: stateFilter,
          pluginKey: pluginFilter,
        }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      }, [entries, pluginMap, q, stateFilter, pluginFilter])
      const groups = useM(() => buildPoolGroups(filtered, pluginMap), [filtered, pluginMap])
      const pluginOptions = useM(() => {
        const ids = /* @__PURE__ */ new Set()
        let unowned = 0
        for (const entry of entries ?? []) {
          const id = typeof entry.pluginId === 'string' ? entry.pluginId.trim() : ''
          if (id !== '') ids.add(id)
          else unowned += 1
        }
        return {
          infos: [...ids]
            .map(
              (id) =>
                pluginMap.get(id) ?? {
                  pluginId: id,
                  title: { en: id },
                  enabled: true,
                  phase: null,
                  origin: 'runtime',
                  installed: false,
                  toolCount: 0,
                  availableCount: 0,
                  managedCount: 0,
                },
            )
            .sort((a, b) => (a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0)),
          unowned,
        }
      }, [entries, pluginMap])
      useE(() => {
        if (pluginFilter === '') return
        if (
          !(pluginFilter === '__unowned__'
            ? pluginOptions.unowned > 0
            : pluginOptions.infos.some((p) => p.pluginId === pluginFilter))
        )
          setPluginFilter('')
      }, [pluginFilter, pluginOptions])
      const slice = useM(() => paginate(groups, page, pageSize), [groups, page, pageSize])
      useE(() => {
        if (page !== slice.page) setPage(slice.page)
      }, [page, slice.page])
      useE(() => {
        setCollapsed({})
        setPage(1)
      }, [q, stateFilter, pluginFilter])
      const openByKey = useM(() => {
        const map = /* @__PURE__ */ new Map()
        for (const g of slice.items) map.set(g.key, !collapsed[g.key])
        return map
      }, [slice, collapsed])
      const visibleRows = useM(() => {
        const rows = []
        for (const g of slice.items) if (openByKey.get(g.key)) rows.push(...g.entries)
        return rows
      }, [slice, openByKey])
      const rowIndex = useM(() => {
        const map = /* @__PURE__ */ new Map()
        visibleRows.forEach((e, i) => map.set(e.name, i))
        return map
      }, [visibleRows])
      const toggleGroup = (key) => {
        setCollapsed((prev) => ({
          ...prev,
          [key]: !prev[key],
        }))
      }
      const expandAll = () => setCollapsed({})
      const collapseAll = () => {
        const next = {}
        for (const g of groups) next[g.key] = true
        setCollapsed(next)
      }
      const refresh = () => setLocalKey((k) => k + 1)
      const closeDrawer = () => {
        requestSeq.current += 1
        explainCtrlRef.current?.abort()
        explainCtrlRef.current = null
        setDrawer(null)
      }
      useE(() => {
        closeDrawer()
        return () => {
          requestSeq.current += 1
          explainCtrlRef.current?.abort()
          explainCtrlRef.current = null
        }
      }, [props.sessionIdx])
      const openExplain = (tool) => {
        if (props.sessionIdx === '') {
          props.notify('error', t('gateway.pool.needSession'))
          return
        }
        explainCtrlRef.current?.abort()
        const ctrl = new AbortController()
        explainCtrlRef.current = ctrl
        const seq = requestSeq.current + 1
        requestSeq.current = seq
        setDrawer({
          tool,
          loading: true,
          error: null,
          explain: null,
        })
        apiGet(
          `${API.explain}?session=${encodeURIComponent(props.sessionIdx)}&tool=${encodeURIComponent(tool)}`,
          { signal: ctrl.signal },
        )
          .then((ex) => {
            if (requestSeq.current === seq && !ctrl.signal.aborted)
              setDrawer({
                tool,
                loading: false,
                error: null,
                explain: ex,
              })
          })
          .catch((err) => {
            if (requestSeq.current === seq && !ctrl.signal.aborted)
              setDrawer({
                tool,
                loading: false,
                error: errorText(err).code,
                explain: null,
              })
          })
      }
      const runAction = (kind, tool) => {
        if (busyRef.current) return
        if (props.sessionIdx === '') {
          props.notify('error', t('gateway.pool.needSession'))
          return
        }
        busyRef.current = true
        setBusy(`${kind}:${tool}`)
        apiWrite('POST', kind === 'unlock' ? API.unlock : kind === 'deny' ? API.deny : API.undeny, {
          session: props.sessionIdx,
          tool,
        })
          .then((res) => {
            if (res.ok) {
              const key =
                kind === 'unlock'
                  ? 'gateway.pool.unlock.done'
                  : kind === 'deny'
                    ? 'gateway.pool.deny.done'
                    : 'gateway.pool.undeny.done'
              props.notify('success', t(key, { tool }))
              refresh()
              if (drawer !== null) closeDrawer()
            } else props.notify('error', reasonLabel(res.code ?? 'GW-E-501'))
          })
          .catch((err) => props.notify('error', reasonLabel(errorText(err).code)))
          .finally(() => {
            busyRef.current = false
            setBusy(null)
          })
      }
      const confirmText = confirm
        ? confirm.kind === 'unlock'
          ? t('gateway.pool.unlockConfirm', { tool: confirm.tool })
          : confirm.kind === 'deny'
            ? t('gateway.pool.denyConfirm', { tool: confirm.tool })
            : t('gateway.pool.undenyConfirm', { tool: confirm.tool })
        : ''
      const drawerActions = []
      if (drawer?.explain) {
        const ex = drawer.explain
        const entry = entries?.find((e) => e.name === ex.tool)
        const wsDenied = ex.blocked?.code === 'WORKSPACE_DENIED' || entry?.deniedBy === 'workspace'
        const wsBlocked = wsDenied || ex.blocked?.code === 'WORKSPACE_SCOPE_BLOCKED'
        if (ex.state !== 'active' && ex.state !== 'denied' && !wsBlocked)
          drawerActions.push({
            label: t('gateway.action.unlock'),
            variant: 'primary',
            onClick: () => {
              closeDrawer()
              setConfirm({
                kind: 'unlock',
                tool: ex.tool,
              })
            },
          })
        if (ex.state === 'denied' && !wsDenied)
          drawerActions.push({
            label: t('gateway.action.undeny'),
            onClick: () => {
              closeDrawer()
              setConfirm({
                kind: 'undeny',
                tool: ex.tool,
              })
            },
          })
        else if (ex.state !== 'denied')
          drawerActions.push({
            label: t('gateway.action.deny'),
            variant: 'danger',
            onClick: () => {
              closeDrawer()
              setConfirm({
                kind: 'deny',
                tool: ex.tool,
              })
            },
          })
      }
      const moveFocus = (index, delta) => {
        const next = index + delta
        if (next < 0 || next >= visibleRows.length) return
        const el = rowRefs.current.get(next)
        if (el) el.focus()
      }
      const renderRow = (e) => {
        const i = rowIndex.get(e.name) ?? 0
        return h(
          'tr',
          {
            key: e.name,
            tabIndex: 0,
            ref: (el) => {
              if (el) rowRefs.current.set(i, el)
              else rowRefs.current.delete(i)
            },
            onKeyDown: (ev) => {
              if (ev.key === 'ArrowDown') {
                ev.preventDefault()
                moveFocus(i, 1)
              } else if (ev.key === 'ArrowUp') {
                ev.preventDefault()
                moveFocus(i, -1)
              } else if (ev.key === 'Enter') {
                ev.preventDefault()
                openExplain(e.name)
              }
            },
          },
          h(
            'td',
            null,
            h('strong', { title: e.name }, e.name),
            e.managed
              ? null
              : h(
                  'span',
                  {
                    className: 'tg-muted',
                    title: t('gateway.pool.inferredTitle'),
                  },
                  ` · ${t(e.inferred ? 'gateway.pool.inferred' : 'gateway.pool.unmanaged')}`,
                ),
          ),
          h(
            'td',
            null,
            h(
              Badge,
              {
                kind: stateKind(e.state),
                title: e.deniedBy === 'workspace' ? reasonLabel('WORKSPACE_DENIED') : void 0,
              },
              t(`gateway.pool.state.${e.state}`),
            ),
          ),
          h(
            'td',
            { title: e.tags.length > 0 ? e.tags.join(', ') : void 0 },
            e.tags.length > 0 ? e.tags.join(', ') : '—',
          ),
          h('td', null, e.tokens === null ? '—' : String(e.tokens)),
          h(
            'td',
            null,
            e.available
              ? h(Badge, { kind: 'success' }, t('gateway.overview.capOn'))
              : h(
                  Badge,
                  { kind: 'warning' },
                  e.reasonCode ? reasonLabel(e.reasonCode) : 'unavailable',
                ),
          ),
          h(
            'td',
            null,
            h(
              'div',
              { className: 'tg-row-actions' },
              h(
                Button,
                {
                  key: 'why',
                  variant: 'ghost',
                  onClick: () => openExplain(e.name),
                },
                t('gateway.action.why'),
              ),
              props.onOpenAudit
                ? h(
                    Button,
                    {
                      key: 'audit',
                      variant: 'ghost',
                      onClick: () => props.onOpenAudit?.(e.name),
                    },
                    t('gateway.pool.audit'),
                  )
                : null,
              e.state !== 'active' && e.state !== 'denied'
                ? h(
                    Button,
                    {
                      key: 'unlock',
                      variant: 'default',
                      disabled: busy !== null || props.sessionIdx === '',
                      onClick: () =>
                        setConfirm({
                          kind: 'unlock',
                          tool: e.name,
                        }),
                    },
                    t('gateway.action.unlock'),
                  )
                : null,
              e.state === 'denied' && e.deniedBy !== 'workspace'
                ? h(
                    Button,
                    {
                      key: 'undeny',
                      variant: 'default',
                      disabled: busy !== null || props.sessionIdx === '',
                      onClick: () =>
                        setConfirm({
                          kind: 'undeny',
                          tool: e.name,
                        }),
                    },
                    t('gateway.action.undeny'),
                  )
                : null,
              e.state !== 'denied'
                ? h(
                    Button,
                    {
                      key: 'deny',
                      variant: 'ghost',
                      disabled: busy !== null || props.sessionIdx === '',
                      onClick: () =>
                        setConfirm({
                          kind: 'deny',
                          tool: e.name,
                        }),
                    },
                    t('gateway.action.deny'),
                  )
                : null,
            ),
          ),
        )
      }
      const locale = getLocale()
      const renderGroup = (g) => {
        const open = openByKey.get(g.key) === true
        const panelId = `tg-pool-group-${g.pluginId === null ? 'unowned' : g.pluginId.replace(/[^A-Za-z0-9_-]/g, '_')}`
        const plugin = g.plugin
        const label = pluginTitle(plugin, g.pluginId ?? t('gateway.pool.unownedPlugin'), locale)
        const packageLabel =
          plugin && label !== plugin.pluginId && g.pluginId !== null ? g.pluginId : void 0
        const description = localizedPluginText(plugin?.description, locale)
        const monogram = (label || g.pluginId || '?').trim().charAt(0).toUpperCase() || '?'
        const statusBadge =
          plugin && plugin.phase === 'failed'
            ? h(Badge, { kind: 'danger' }, t('gateway.pool.plugin.failed'))
            : plugin && !plugin.enabled
              ? h(Badge, { kind: 'warning' }, t('gateway.pool.plugin.disabled'))
              : null
        return h(
          'section',
          {
            key: g.key,
            className: 'tg-pool-group',
            'data-plugin-id': g.pluginId ?? '',
            'data-plugin-origin': plugin?.origin ?? '',
            'data-plugin-phase': plugin?.phase ?? '',
          },
          h(
            'div',
            { className: 'tg-pool-group-head' },
            h(
              'button',
              {
                type: 'button',
                className: 'tg-group-toggle tg-pool-group-toggle',
                'aria-expanded': open ? 'true' : 'false',
                'aria-controls': panelId,
                title: open ? t('gateway.pool.group.collapse') : t('gateway.pool.group.expand'),
                onClick: () => toggleGroup(g.key),
              },
              h(
                'svg',
                {
                  className: `tg-caret${open ? ' tg-caret--open' : ''}`,
                  width: 12,
                  height: 12,
                  viewBox: '0 0 12 12',
                  'aria-hidden': 'true',
                },
                h('path', {
                  d: 'M3 2l6 4-6 4z',
                  fill: 'currentColor',
                }),
              ),
              g.pluginId !== null
                ? h(
                    'span',
                    {
                      className: 'tg-plugin-mark',
                      'aria-hidden': 'true',
                    },
                    plugin?.icon
                      ? h('img', {
                          className: 'tg-plugin-icon',
                          src: plugin.icon,
                          alt: '',
                          width: 20,
                          height: 20,
                          loading: 'lazy',
                          decoding: 'async',
                        })
                      : h('span', { className: 'tg-plugin-monogram' }, monogram),
                  )
                : null,
              h(
                'span',
                { className: 'tg-pool-group-text' },
                h(
                  'span',
                  { className: 'tg-pool-group-titleline' },
                  h(
                    'strong',
                    {
                      className: 'tg-pool-group-name',
                      title: label,
                    },
                    label,
                  ),
                  packageLabel
                    ? h(
                        'span',
                        {
                          className: 'tg-plugin-package',
                          title: packageLabel,
                        },
                        packageLabel,
                      )
                    : null,
                  plugin?.version
                    ? h('span', { className: 'tg-plugin-version' }, `v${plugin.version}`)
                    : null,
                  plugin
                    ? h(
                        Badge,
                        { kind: originKind(plugin.origin) },
                        t(`gateway.pool.origin.${plugin.origin}`),
                      )
                    : null,
                  statusBadge,
                ),
                description
                  ? h(
                      'span',
                      {
                        className: 'tg-plugin-desc',
                        title: description,
                      },
                      description,
                    )
                  : null,
              ),
              h(
                Badge,
                { kind: 'muted' },
                t('gateway.pool.group.count', { count: g.entries.length }),
              ),
            ),
            h(
              'div',
              { className: 'tg-pool-group-badges' },
              g.counts.active > 0
                ? h(
                    Badge,
                    { kind: 'success' },
                    t('gateway.pool.group.active', { count: g.counts.active }),
                  )
                : null,
              g.counts.suspended > 0
                ? h(
                    Badge,
                    { kind: 'warning' },
                    t('gateway.pool.group.suspended', { count: g.counts.suspended }),
                  )
                : null,
              g.counts.denied > 0
                ? h(
                    Badge,
                    { kind: 'danger' },
                    t('gateway.pool.group.denied', { count: g.counts.denied }),
                  )
                : null,
            ),
          ),
          open
            ? h(
                'div',
                {
                  id: panelId,
                  className: 'tg-table-wrap tg-pool-group-table',
                  tabIndex: 0,
                  role: 'region',
                  'aria-label': label,
                },
                h(
                  'table',
                  { className: 'tg-table' },
                  h(
                    'thead',
                    null,
                    h(
                      'tr',
                      null,
                      h('th', null, t('gateway.pool.col.name')),
                      h('th', null, t('gateway.pool.col.state')),
                      h('th', null, t('gateway.pool.col.tags')),
                      h('th', null, t('gateway.pool.col.tokens')),
                      h('th', null, t('gateway.pool.col.availability')),
                      h('th', null, t('gateway.pool.col.actions')),
                    ),
                  ),
                  h('tbody', null, g.entries.map(renderRow)),
                ),
              )
            : null,
        )
      }
      return h(
        'div',
        null,
        h(
          Card,
          {
            title: t('gateway.tab.pool'),
            actions:
              props.onOpenAudit || props.onOpenWorkspaces
                ? [
                    props.onOpenWorkspaces
                      ? h(
                          Button,
                          {
                            key: 'ws',
                            variant: 'ghost',
                            onClick: props.onOpenWorkspaces,
                          },
                          t('gateway.pool.openWorkspaces'),
                        )
                      : null,
                    props.onOpenAudit
                      ? h(
                          Button,
                          {
                            key: 'audit',
                            variant: 'ghost',
                            onClick: () => props.onOpenAudit?.(),
                          },
                          t('gateway.pool.openAudit'),
                        )
                      : null,
                  ]
                : void 0,
          },
          h(
            'div',
            { className: 'tg-toolbar' },
            h('input', {
              className: 'tg-input',
              style: { minWidth: '240px' },
              placeholder: t('gateway.pool.search'),
              'aria-label': t('gateway.pool.search'),
              value: q,
              onChange: (ev) => setQ(ev.target.value),
            }),
            h(
              'select',
              {
                className: 'tg-select',
                'aria-label': t('gateway.pool.filterPlugin'),
                title: t('gateway.pool.filterPlugin'),
                value: pluginFilter,
                onChange: (ev) => setPluginFilter(ev.target.value),
              },
              h(
                'option',
                {
                  key: 'all',
                  value: '',
                },
                `${t('gateway.pool.filterPlugin')}: ${t('gateway.pool.all')}`,
              ),
              pluginOptions.infos.map((p) =>
                h(
                  'option',
                  {
                    key: p.pluginId,
                    value: p.pluginId,
                  },
                  t('gateway.pool.pluginOption', {
                    title: pluginTitle(p, p.pluginId, locale),
                    count: p.toolCount,
                  }),
                ),
              ),
              pluginOptions.unowned > 0
                ? h(
                    'option',
                    {
                      key: UNOWNED_GROUP_KEY,
                      value: UNOWNED_GROUP_KEY,
                    },
                    t('gateway.pool.pluginOption', {
                      title: t('gateway.pool.unownedPlugin'),
                      count: pluginOptions.unowned,
                    }),
                  )
                : null,
            ),
            h(
              'select',
              {
                className: 'tg-select',
                'aria-label': t('gateway.pool.filterState'),
                title: t('gateway.pool.filterState'),
                value: stateFilter,
                onChange: (ev) => setStateFilter(ev.target.value),
              },
              h(
                'option',
                {
                  key: 'all',
                  value: '',
                },
                `${t('gateway.pool.filterState')}: ${t('gateway.pool.all')}`,
              ),
              STATE_ORDER.map((s) =>
                h(
                  'option',
                  {
                    key: s,
                    value: s,
                  },
                  t(`gateway.pool.state.${s}`),
                ),
              ),
            ),
            q !== '' || stateFilter !== '' || pluginFilter !== ''
              ? h(
                  Button,
                  {
                    variant: 'ghost',
                    onClick: () => {
                      setQ('')
                      setStateFilter('')
                      setPluginFilter('')
                    },
                  },
                  t('gateway.pool.clearFilters'),
                )
              : null,
            h(
              'span',
              { className: 'tg-muted' },
              t('gateway.pool.totalSummary', {
                tools: filtered.length,
                plugins: groups.length,
              }),
            ),
          ),
          plugins !== null
            ? h(
                'div',
                {
                  className: 'tg-pool-catalog-bar',
                  title: t('gateway.pool.catalog.sources', {
                    sources: plugins.sources.length > 0 ? plugins.sources.join(' · ') : '—',
                  }),
                },
                h(
                  'span',
                  { className: 'tg-pool-catalog-summary' },
                  plugins.supported
                    ? t('gateway.pool.catalog.summary', {
                        installed: plugins.hostPluginInstalled,
                        active: plugins.hostPluginActive,
                        total: plugins.hostPluginTotal,
                      })
                    : t('gateway.pool.catalog.unsupported'),
                ),
                plugins.supported && plugins.sources.length > 0
                  ? h(
                      'span',
                      { className: 'tg-pool-catalog-sources' },
                      t('gateway.pool.catalog.sources', { sources: plugins.sources.join(' · ') }),
                    )
                  : null,
              )
            : null,
          groups.length > 0
            ? h(
                'div',
                { className: 'tg-toolbar tg-pool-group-controls' },
                h(
                  Button,
                  {
                    variant: 'ghost',
                    onClick: expandAll,
                  },
                  t('gateway.pool.group.expandAll'),
                ),
                h(
                  Button,
                  {
                    variant: 'ghost',
                    onClick: collapseAll,
                  },
                  t('gateway.pool.group.collapseAll'),
                ),
              )
            : null,
          !props.sessionIdx
            ? h(
                'div',
                { className: 'tg-toolbar' },
                h('span', { className: 'tg-muted' }, t('gateway.pool.needSession')),
                props.defaultSessionIdx && props.onPickSession
                  ? h(
                      Button,
                      {
                        variant: 'default',
                        onClick: props.onPickSession,
                      },
                      t('gateway.pool.pickSession', { idx: props.defaultSessionIdx }),
                    )
                  : null,
              )
            : null,
          error
            ? h(ErrorBox, {
                code: error,
                onRetry: refresh,
              })
            : null,
          entries === null && !error
            ? h(Skeleton, { cards: 2 })
            : filtered.length === 0
              ? h(Empty, { text: t('gateway.pool.empty') })
              : h('div', { className: 'tg-pool-groups' }, slice.items.map(renderGroup)),
          h(Pagination, {
            page: slice.page,
            pageCount: slice.pageCount,
            total: groups.length,
            pageSize,
            pageSizes: PAGE_SIZES,
            summary: t('gateway.pool.group.pager', {
              groups: groups.length,
              page: slice.page,
              pages: slice.pageCount,
              tools: filtered.length,
            }),
            onPageChange: setPage,
            onPageSizeChange: (next) => {
              setPageSize(next)
              setPage(1)
            },
          }),
        ),
        confirm
          ? h(ConfirmModal, {
              title:
                confirm.kind === 'unlock'
                  ? t('gateway.action.unlock')
                  : confirm.kind === 'deny'
                    ? t('gateway.action.deny')
                    : t('gateway.action.undeny'),
              message: confirmText,
              danger: confirm.kind === 'deny',
              onCancel: () => setConfirm(null),
              onConfirm: () => {
                const target = confirm
                setConfirm(null)
                runAction(target.kind, target.tool)
              },
            })
          : null,
        drawer
          ? h(ExplainDrawer, {
              tool: drawer.tool,
              loading: drawer.loading,
              error: drawer.error,
              explain: drawer.explain,
              actions: drawerActions,
              onClose: closeDrawer,
            })
          : null,
      )
    }
    var PoolPage = memo(PoolPageImpl)
    // src/client/pages/Session.ts
    /** 当前会话页：工作空间归属、四组集合、指纹与最近决策原因链。 */
    function nameList(names) {
      if (!names || names.length === 0)
        return [
          h(
            'span',
            {
              key: 'empty',
              className: 'tg-muted',
            },
            t('gateway.session.emptyList'),
          ),
        ]
      return names.map((n) =>
        h(
          Badge,
          {
            key: n,
            kind: 'muted',
            title: n,
          },
          n,
        ),
      )
    }
    function SessionPageImpl(props) {
      const actions = props.onNavigate
        ? [
            h(
              Button,
              {
                key: 'pool',
                variant: 'ghost',
                onClick: () => props.onNavigate?.('pool'),
              },
              t('gateway.session.openPool'),
            ),
            h(
              Button,
              {
                key: 'workspaces',
                variant: 'ghost',
                onClick: () => props.onNavigate?.('workspaces'),
              },
              t('gateway.session.openWorkspaces'),
            ),
          ]
        : void 0
      const s = props.status.session
      if (!s)
        return h(
          Card,
          {
            title: t('gateway.session.title'),
            actions,
          },
          h(Empty, { text: t('gateway.session.none') }),
        )
      const ws = s.workspace
      const promoted = s.promotedTools ?? []
      return h(
        'div',
        null,
        h(
          Card,
          {
            title: t('gateway.session.title'),
            actions,
          },
          h(
            'div',
            {
              className: 'tg-row-actions',
              style: { marginBottom: '8px' },
            },
            h(
              Badge,
              {
                key: 'idx',
                kind: 'info',
              },
              s.index,
            ),
            s.presetId
              ? h(
                  Badge,
                  {
                    key: 'preset',
                    kind: 'info',
                    title: s.presetId,
                  },
                  t(s.ptcBypass ? 'gateway.session.presetBypass' : 'gateway.session.preset', {
                    preset: s.presetId,
                    count: s.presetToolCount ?? '—',
                  }),
                )
              : null,
            !s.ptcBypass && typeof s.budgetTools === 'number'
              ? h(
                  Badge,
                  {
                    key: 'budget',
                    kind: 'muted',
                  },
                  t(
                    s.budgetDynamic
                      ? 'gateway.session.dynamicBudget'
                      : 'gateway.session.staticBudget',
                    {
                      tools: s.budgetTools,
                      tokens: s.budgetTokens ?? 0,
                    },
                  ),
                )
              : null,
            s.ptcBypass
              ? h(
                  Badge,
                  {
                    key: 'ptcBypass',
                    kind: 'warning',
                    title: t('gateway.session.ptcBypassNote'),
                  },
                  t('gateway.session.ptcBypass'),
                )
              : null,
            h(
              Badge,
              {
                key: 'fp',
                kind: 'muted',
                title: s.fingerprint,
              },
              `fp ${s.fingerprint ? s.fingerprint.slice(0, 12) : '—'}`,
            ),
            s.overBudget
              ? h(
                  Badge,
                  {
                    key: 'over',
                    kind: 'danger',
                  },
                  t('gateway.session.overBudget'),
                )
              : null,
            typeof s.tokenSavedRatio === 'number' && typeof s.visibleCount === 'number'
              ? h(
                  Badge,
                  {
                    key: 'savings',
                    kind: 'success',
                  },
                  t('gateway.session.visibleSavings', {
                    visible: s.visibleCount,
                    saved: Math.round(s.tokenSavedRatio * 100),
                  }),
                )
              : null,
          ),
          h(
            'p',
            { className: 'tg-muted' },
            t('gateway.session.fingerprint', {
              fp: s.fingerprint ? s.fingerprint.slice(0, 12) : '—',
              changes: s.fingerprintChanges,
              streak: s.cacheHitStreak,
              cooldown: s.cooldownRemaining,
              tokens: s.tokenEstimate,
              steps: s.steps,
            }),
          ),
          h(
            'div',
            { className: 'tg-kv' },
            h('span', { className: 'tg-kv-k' }, t('gateway.session.workspace')),
            h(
              'span',
              { className: 'tg-kv-v' },
              ws
                ? `${ws.index || '—'} · ${ws.mode === 'custom' ? t('gateway.ws.custom') : t('gateway.ws.inherit')} · pinned ${ws.pinnedCount} · denied ${ws.deniedCount}`
                : t('gateway.session.inherit'),
            ),
          ),
          ws
            ? h(
                'p',
                { className: 'tg-inline-note' },
                t('gateway.session.workspaceMeta', {
                  source: t(`gateway.session.source.${ws.source}`),
                  revision: ws.reconciledRevision ?? '—',
                }),
              )
            : null,
        ),
        h(
          'div',
          { className: 'tg-grid' },
          h(
            Card,
            { title: t('gateway.session.baseSet') },
            h('div', { className: 'tg-chips' }, nameList(s.baseSet)),
          ),
          h(
            Card,
            { title: t('gateway.session.promotedTools') },
            s.ptcBypass
              ? h('p', { className: 'tg-muted' }, t('gateway.session.ptcBypassNote'))
              : h('div', { className: 'tg-chips' }, nameList(promoted)),
          ),
          h(Card, { title: t('gateway.session.hostExempt') }, [
            h(
              'p',
              { key: 'visible' },
              t('gateway.overview.modelVisible', {
                count: s.modelVisibleCount ?? s.visibleCount ?? s.activeSet.length,
                exempt: s.hostExemptVisibleCount ?? 0,
              }),
            ),
            h(
              'div',
              {
                key: 'names',
                className: 'tg-chips',
              },
              nameList(s.hostExemptVisibleNames ?? []),
            ),
          ]),
          h(
            Card,
            { title: t('gateway.session.pinnedSnapshot') },
            h('div', { className: 'tg-chips' }, nameList(s.pinnedSnapshot)),
          ),
          h(
            Card,
            { title: t('gateway.session.activeSet') },
            h('div', { className: 'tg-chips' }, nameList(s.activeSet)),
          ),
          h(
            Card,
            { title: t('gateway.session.suspended') },
            h('div', { className: 'tg-chips' }, nameList(s.suspended)),
          ),
          h(
            Card,
            { title: t('gateway.session.denied') },
            h('div', { className: 'tg-chips' }, nameList(s.denied)),
          ),
          h(
            Card,
            { title: t('gateway.session.candidateHint') },
            h('div', { className: 'tg-chips' }, nameList(s.candidateHint)),
          ),
        ),
        h(
          Card,
          { title: t('gateway.session.lastChange') },
          !s.lastChange
            ? h('p', { className: 'tg-muted' }, t('gateway.session.lastChange.none'))
            : [
                h(
                  'p',
                  {
                    key: 'meta',
                    className: 'tg-muted',
                  },
                  `step ${s.lastChange.step} · ${new Date(s.lastChange.at).toLocaleString()}`,
                ),
                h(
                  'h4',
                  {
                    key: 'r',
                    className: 'tg-section-title',
                  },
                  t('gateway.session.reasons'),
                ),
                h(
                  'ul',
                  {
                    key: 'rl',
                    className: 'tg-list',
                  },
                  s.lastChange.reasons.length === 0
                    ? h(
                        'li',
                        {
                          key: 'none',
                          className: 'tg-muted',
                        },
                        t('gateway.common.none'),
                      )
                    : s.lastChange.reasons.map((r, i) =>
                        h(
                          'li',
                          { key: `r-${i}` },
                          `${r.type}${r.tool ? ` · ${r.tool}` : ''}${r.score !== void 0 ? ` · ${r.score.toFixed(2)}` : ''}${r.detail ? ` · ${r.detail}` : ''}`,
                        ),
                      ),
                ),
                h(
                  'h4',
                  {
                    key: 'b',
                    className: 'tg-section-title',
                  },
                  t('gateway.session.blocked'),
                ),
                s.lastChange.blocked.length === 0
                  ? h(
                      'p',
                      {
                        key: 'bn',
                        className: 'tg-muted',
                      },
                      t('gateway.common.none'),
                    )
                  : h(
                      'ul',
                      {
                        key: 'bl',
                        className: 'tg-list',
                      },
                      s.lastChange.blocked.map((b, i) =>
                        h('li', { key: `b-${i}` }, `${b.name} — ${reasonLabel(b.code)}`),
                      ),
                    ),
              ],
        ),
      )
    }
    var SessionPage = memo(SessionPageImpl)
    // src/client/pages/Audit.ts
    /** 审计页（v1.17）：服务端过滤/分页/统计/分面、事件详情、CSV/JSON 导出（脱敏字段）。 */
    var TIME_RANGES = ['all', '15m', '1h', '24h', '7d', '30d']
    var RANGE_MS = {
      '15m': 9e5,
      '1h': 36e5,
      '24h': 864e5,
      '7d': 6048e5,
      '30d': 2592e6,
    }
    var ACTORS = ['policy', 'user', 'guard', 'system']
    function filterParams(f) {
      const params = new URLSearchParams()
      if (f.kind.trim() !== '') params.set('kind', f.kind.trim())
      if (f.tool.trim() !== '') params.set('tool', f.tool.trim())
      if (f.actor !== '') params.set('actor', f.actor)
      if (f.workspace !== '') params.set('workspace', f.workspace)
      if (f.reasonCode !== '') params.set('reasonCode', f.reasonCode)
      if (f.q.trim() !== '') params.set('q', f.q.trim())
      if (f.timeRange !== 'all') params.set('since', String(Date.now() - RANGE_MS[f.timeRange]))
      return params
    }
    function eventDetailText(ev) {
      if (!ev.detail) return '—'
      const entries = Object.entries(ev.detail)
      return entries.length > 0 ? entries.map(([k, v]) => `${k}=${String(v)}`).join(' ') : '—'
    }
    function formatTime(ts) {
      try {
        return new Date(ts).toLocaleString()
      } catch {
        return String(ts)
      }
    }
    function formatIso(ts) {
      try {
        return new Date(ts).toISOString()
      } catch {
        return String(ts)
      }
    }
    function AuditPageImpl(props) {
      const [kind, setKind] = useS('')
      const [tool, setTool] = useS(props.initialTool ?? '')
      const [actor, setActor] = useS('')
      const [workspace, setWorkspace] = useS('')
      const [reasonCode, setReasonCode] = useS('')
      const [q, setQ] = useS('')
      const [timeRange, setTimeRange] = useS('all')
      const [result, setResult] = useS(null)
      const [error, setError] = useS(null)
      const [localKey, setLocalKey] = useS(0)
      const [page, setPage] = useS(1)
      const [pageSize, setPageSize] = useS(20)
      const [selectedIdx, setSelectedIdx] = useS(null)
      const [exporting, setExporting] = useS(null)
      const resultSigRef = useR('')
      const filters = {
        kind,
        tool,
        actor,
        workspace,
        reasonCode,
        q,
        timeRange,
      }
      const notify = props.notify ?? (() => void 0)
      useE(() => {
        const ctrl = new AbortController()
        const timer = setTimeout(() => {
          const params = filterParams({
            kind,
            tool,
            actor,
            workspace,
            reasonCode,
            q,
            timeRange,
          })
          params.set('limit', String(pageSize))
          params.set('offset', String((page - 1) * pageSize))
          params.set('order', 'desc')
          apiGet(`${API.audit}/query?${params.toString()}`, { signal: ctrl.signal })
            .then((res) => {
              const sig = JSON.stringify(res)
              if (sig !== resultSigRef.current) {
                resultSigRef.current = sig
                setResult(res)
              }
              setError(null)
            })
            .catch((err) => {
              if (!isAborted(err)) setError(errorText(err).code)
            })
        }, 200)
        return () => {
          clearTimeout(timer)
          ctrl.abort()
        }
      }, [
        props.refreshKey,
        kind,
        tool,
        actor,
        workspace,
        reasonCode,
        q,
        timeRange,
        page,
        pageSize,
        localKey,
      ])
      const pageCount = useM(
        () => Math.max(1, Math.ceil((result?.total ?? 0) / pageSize)),
        [result?.total, pageSize],
      )
      useE(() => {
        if (result && page > pageCount) setPage(pageCount)
      }, [result, page, pageCount])
      useE(() => {
        setSelectedIdx(null)
      }, [kind, tool, actor, workspace, reasonCode, q, timeRange, page, pageSize])
      const selected = useM(() => {
        if (!result || selectedIdx === null) return null
        return result.items[selectedIdx - result.offset] ?? null
      }, [result, selectedIdx])
      const hasFilters =
        kind.trim() !== '' ||
        tool.trim() !== '' ||
        actor !== '' ||
        workspace !== '' ||
        reasonCode !== '' ||
        q.trim() !== '' ||
        timeRange !== 'all'
      const clearFilters = () => {
        setKind('')
        setTool('')
        setActor('')
        setWorkspace('')
        setReasonCode('')
        setQ('')
        setTimeRange('all')
        setPage(1)
      }
      const runExport = (format) => {
        if (exporting !== null) return
        setExporting(format)
        const params = filterParams(filters)
        params.set('format', format)
        apiGet(`${API.audit}/export?${params.toString()}`)
          .then((res) => {
            try {
              const blob = new Blob([res.content], { type: res.mime })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url
              a.download = res.filename
              document.body.appendChild(a)
              a.click()
              a.remove()
              setTimeout(() => URL.revokeObjectURL(url), 1e3)
            } catch {
              notify('error', t('gateway.audit.export.failed'))
              return
            }
            notify(
              'success',
              res.truncated
                ? t('gateway.audit.export.doneTruncated', {
                    count: res.exported,
                    total: res.total,
                  })
                : t('gateway.audit.export.done', { count: res.exported }),
            )
          })
          .catch((err) => {
            notify('error', `${t('gateway.audit.export.failed')} (${errorText(err).code})`)
          })
          .finally(() => setExporting(null))
      }
      const facets = result?.facets
      const workspaceOptions = facets?.workspaces ?? []
      const reasonOptions = facets?.reasonCodes ?? []
      return h(
        'div',
        null,
        h(
          Card,
          {
            title: t('gateway.audit.title'),
            actions: props.onOpenPool
              ? h(
                  Button,
                  {
                    variant: 'ghost',
                    onClick: props.onOpenPool,
                  },
                  t('gateway.audit.openPool'),
                )
              : void 0,
          },
          result
            ? h(
                'div',
                { className: 'tg-audit-stats' },
                h(
                  'div',
                  { className: 'tg-audit-stat' },
                  h('div', { className: 'tg-audit-stat-k' }, t('gateway.audit.summary.stored')),
                  h(
                    'div',
                    {
                      className: 'tg-audit-stat-v',
                      'data-audit-stat': 'stored',
                    },
                    String(result.stats.stored),
                  ),
                ),
                h(
                  'div',
                  { className: 'tg-audit-stat' },
                  h('div', { className: 'tg-audit-stat-k' }, t('gateway.audit.summary.matched')),
                  h(
                    'div',
                    {
                      className: 'tg-audit-stat-v',
                      'data-audit-stat': 'matched',
                    },
                    String(result.total),
                  ),
                ),
                h(
                  'div',
                  { className: 'tg-audit-stat' },
                  h('div', { className: 'tg-audit-stat-k' }, t('gateway.audit.summary.dropped')),
                  h(
                    'div',
                    {
                      className: 'tg-audit-stat-v',
                      'data-audit-stat': 'dropped',
                    },
                    String(result.stats.dropped),
                  ),
                ),
                h(
                  'div',
                  { className: 'tg-audit-stat' },
                  h('div', { className: 'tg-audit-stat-k' }, t('gateway.audit.summary.retention')),
                  h(
                    'div',
                    {
                      className: 'tg-audit-stat-v',
                      'data-audit-stat': 'retention',
                    },
                    t('gateway.audit.summary.days', { days: result.stats.retentionDays }),
                  ),
                ),
                h(
                  'div',
                  { className: 'tg-audit-stat' },
                  h('div', { className: 'tg-audit-stat-k' }, t('gateway.audit.summary.maxEntries')),
                  h('div', { className: 'tg-audit-stat-v' }, String(result.stats.maxEntries)),
                ),
              )
            : null,
          h(
            'div',
            { className: 'tg-audit-filters' },
            h(
              'label',
              {
                className: 'tg-audit-field',
                style: { flex: '2 1 220px' },
              },
              h('span', null, t('gateway.audit.filterQ')),
              h('input', {
                className: 'tg-input',
                placeholder: t('gateway.audit.filterQPlaceholder'),
                value: q,
                onChange: (ev) => {
                  setQ(ev.target.value)
                  setPage(1)
                },
              }),
            ),
            h(
              'label',
              { className: 'tg-audit-field' },
              h('span', null, t('gateway.audit.filterKind')),
              h('input', {
                className: 'tg-input',
                list: 'tg-audit-kinds',
                placeholder: t('gateway.audit.filterKindPlaceholder'),
                value: kind,
                onChange: (ev) => {
                  setKind(ev.target.value)
                  setPage(1)
                },
              }),
              h(
                'datalist',
                { id: 'tg-audit-kinds' },
                (facets?.kinds ?? []).map((f) =>
                  h(
                    'option',
                    {
                      key: f.value,
                      value: f.value,
                    },
                    String(f.count),
                  ),
                ),
              ),
            ),
            h(
              'label',
              { className: 'tg-audit-field' },
              h('span', null, t('gateway.audit.filterTool')),
              h('input', {
                className: 'tg-input',
                list: 'tg-audit-tools',
                placeholder: t('gateway.audit.filterToolPlaceholder'),
                value: tool,
                onChange: (ev) => {
                  setTool(ev.target.value)
                  setPage(1)
                },
              }),
              h(
                'datalist',
                { id: 'tg-audit-tools' },
                (facets?.tools ?? []).map((f) =>
                  h(
                    'option',
                    {
                      key: f.value,
                      value: f.value,
                    },
                    String(f.count),
                  ),
                ),
              ),
            ),
            h(
              'label',
              { className: 'tg-audit-field' },
              h('span', null, t('gateway.audit.filterActor')),
              h(
                'select',
                {
                  className: 'tg-select',
                  value: actor,
                  onChange: (ev) => {
                    setActor(ev.target.value)
                    setPage(1)
                  },
                },
                h(
                  'option',
                  {
                    key: 'all',
                    value: '',
                  },
                  t('gateway.audit.allActors'),
                ),
                ACTORS.map((a) =>
                  h(
                    'option',
                    {
                      key: a,
                      value: a,
                    },
                    t(`gateway.audit.actor.${a}`),
                  ),
                ),
              ),
            ),
            h(
              'label',
              { className: 'tg-audit-field' },
              h('span', null, t('gateway.audit.filterWorkspace')),
              h(
                'select',
                {
                  className: 'tg-select',
                  value: workspace,
                  onChange: (ev) => {
                    setWorkspace(ev.target.value)
                    setPage(1)
                  },
                },
                h(
                  'option',
                  {
                    key: 'all',
                    value: '',
                  },
                  t('gateway.audit.allWorkspaces'),
                ),
                workspace !== '' && !workspaceOptions.some((w) => w.value === workspace)
                  ? h(
                      'option',
                      {
                        key: 'current',
                        value: workspace,
                      },
                      workspace,
                    )
                  : null,
                workspaceOptions.map((w) =>
                  h(
                    'option',
                    {
                      key: w.value,
                      value: w.value,
                    },
                    t('gateway.audit.optionWithCount', {
                      value: w.value,
                      count: w.count,
                    }),
                  ),
                ),
              ),
            ),
            h(
              'label',
              { className: 'tg-audit-field' },
              h('span', null, t('gateway.audit.filterReasonCode')),
              h(
                'select',
                {
                  className: 'tg-select',
                  value: reasonCode,
                  onChange: (ev) => {
                    setReasonCode(ev.target.value)
                    setPage(1)
                  },
                },
                h(
                  'option',
                  {
                    key: 'all',
                    value: '',
                  },
                  t('gateway.audit.allReasonCodes'),
                ),
                reasonCode !== '' && !reasonOptions.some((r) => r.value === reasonCode)
                  ? h(
                      'option',
                      {
                        key: 'current',
                        value: reasonCode,
                      },
                      reasonCode,
                    )
                  : null,
                reasonOptions.map((r) =>
                  h(
                    'option',
                    {
                      key: r.value,
                      value: r.value,
                    },
                    t('gateway.audit.optionWithCount', {
                      value: r.value,
                      count: r.count,
                    }),
                  ),
                ),
              ),
            ),
            h(
              'label',
              {
                className: 'tg-audit-field',
                style: { flex: '0 1 140px' },
              },
              h('span', null, t('gateway.audit.filterTime')),
              h(
                'select',
                {
                  className: 'tg-select',
                  value: timeRange,
                  onChange: (ev) => {
                    setTimeRange(ev.target.value)
                    setPage(1)
                  },
                },
                TIME_RANGES.map((r) =>
                  h(
                    'option',
                    {
                      key: r,
                      value: r,
                    },
                    t(`gateway.audit.time.${r}`),
                  ),
                ),
              ),
            ),
            h(
              'div',
              { className: 'tg-audit-actions' },
              h(
                Button,
                {
                  variant: 'default',
                  onClick: () => setLocalKey((k) => k + 1),
                },
                t('gateway.nav.refresh'),
              ),
              hasFilters
                ? h(
                    Button,
                    {
                      variant: 'ghost',
                      onClick: clearFilters,
                    },
                    t('gateway.audit.clearFilters'),
                  )
                : null,
              h(
                Button,
                {
                  variant: 'default',
                  disabled: exporting !== null,
                  onClick: () => runExport('csv'),
                },
                exporting === 'csv' ? t('gateway.audit.exporting') : t('gateway.audit.exportCsv'),
              ),
              h(
                Button,
                {
                  variant: 'default',
                  disabled: exporting !== null,
                  onClick: () => runExport('json'),
                },
                exporting === 'json' ? t('gateway.audit.exporting') : t('gateway.audit.exportJson'),
              ),
            ),
          ),
          h('p', { className: 'tg-inline-note' }, t('gateway.audit.note')),
          error
            ? h(ErrorBox, {
                code: error,
                onRetry: () => setLocalKey((k) => k + 1),
              })
            : null,
          result === null && !error
            ? h(Skeleton, { cards: 2 })
            : result === null || result.items.length === 0
              ? h(Empty, { text: t('gateway.audit.empty') })
              : h(
                  'div',
                  {
                    className: 'tg-table-wrap',
                    tabIndex: 0,
                    role: 'region',
                    'aria-label': t('gateway.audit.title'),
                  },
                  h(
                    'table',
                    { className: 'tg-table' },
                    h(
                      'thead',
                      null,
                      h(
                        'tr',
                        null,
                        h('th', null, t('gateway.audit.col.time')),
                        h('th', null, t('gateway.audit.col.kind')),
                        h('th', null, t('gateway.audit.col.actor')),
                        h('th', null, t('gateway.audit.col.tool')),
                        h('th', null, t('gateway.audit.col.code')),
                        h('th', null, t('gateway.audit.col.workspace')),
                        h('th', null, t('gateway.audit.col.detail')),
                        h('th', null, t('gateway.audit.col.actions')),
                      ),
                    ),
                    h(
                      'tbody',
                      null,
                      result.items.map((ev, i) => {
                        const absIdx = result.offset + i
                        const detail = eventDetailText(ev)
                        const rowKey = `${ev.ts}-${absIdx}`
                        const isSelected = selectedIdx === absIdx
                        return h(
                          'tr',
                          {
                            key: rowKey,
                            className: `tg-audit-row${isSelected ? ' tg-row--selected' : ''}`,
                            'aria-selected': isSelected ? 'true' : void 0,
                          },
                          h('td', null, formatTime(ev.ts)),
                          h('td', null, ev.kind),
                          h('td', null, t(`gateway.audit.actor.${ev.actor}`)),
                          h('td', { title: ev.tool }, ev.tool ?? '—'),
                          h('td', null, ev.reasonCode ?? '—'),
                          h('td', { title: ev.workspace }, ev.workspace ?? '—'),
                          h(
                            'td',
                            {
                              className: 'tg-cell-wrap',
                              title: detail,
                            },
                            detail,
                          ),
                          h(
                            'td',
                            null,
                            h(
                              Button,
                              {
                                variant: 'ghost',
                                'aria-expanded': isSelected ? 'true' : 'false',
                                onClick: () => setSelectedIdx(isSelected ? null : absIdx),
                              },
                              isSelected
                                ? t('gateway.audit.detail.close')
                                : t('gateway.audit.action.detail'),
                            ),
                          ),
                        )
                      }),
                    ),
                  ),
                ),
          selected
            ? h(
                'section',
                {
                  className: 'tg-audit-detail',
                  'aria-label': t('gateway.audit.detail.title'),
                  'data-audit-detail': 'true',
                },
                h(
                  'div',
                  { className: 'tg-audit-detail-head' },
                  h('strong', null, t('gateway.audit.detail.title')),
                  h(
                    Button,
                    {
                      variant: 'ghost',
                      onClick: () => setSelectedIdx(null),
                    },
                    t('gateway.audit.detail.close'),
                  ),
                ),
                h(
                  'div',
                  { className: 'tg-audit-detail-grid' },
                  h(
                    'div',
                    null,
                    h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.time')),
                    h(
                      'div',
                      { className: 'tg-audit-detail-v' },
                      `${formatTime(selected.ts)} · ${formatIso(selected.ts)}`,
                    ),
                  ),
                  h(
                    'div',
                    null,
                    h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.kind')),
                    h('div', { className: 'tg-audit-detail-v' }, selected.kind),
                  ),
                  h(
                    'div',
                    null,
                    h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.actor')),
                    h(
                      'div',
                      { className: 'tg-audit-detail-v' },
                      t(`gateway.audit.actor.${selected.actor}`),
                    ),
                  ),
                  h(
                    'div',
                    null,
                    h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.tool')),
                    h('div', { className: 'tg-audit-detail-v' }, selected.tool ?? '—'),
                  ),
                  h(
                    'div',
                    null,
                    h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.code')),
                    h('div', { className: 'tg-audit-detail-v' }, selected.reasonCode ?? '—'),
                  ),
                  h(
                    'div',
                    null,
                    h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.workspace')),
                    h('div', { className: 'tg-audit-detail-v' }, selected.workspace ?? '—'),
                  ),
                ),
                selected.detail
                  ? h(
                      'div',
                      { className: 'tg-audit-detail-detail' },
                      h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.detail.raw')),
                      h('pre', { className: 'tg-pre' }, JSON.stringify(selected.detail, null, 2)),
                    )
                  : null,
              )
            : null,
          h(Pagination, {
            page,
            pageCount,
            total: result?.total ?? 0,
            pageSize,
            pageSizes: PAGE_SIZES,
            onPageChange: (next) => {
              setSelectedIdx(null)
              setPage(next)
            },
            onPageSizeChange: (next) => {
              setSelectedIdx(null)
              setPageSize(next)
              setPage(1)
            },
          }),
        ),
      )
    }
    var AuditPage = memo(AuditPageImpl)
    // src/client/pages/Config.ts
    /** 配置页：分组展示 + 结构化编辑（数值范围 / 枚举 / 布尔 / 常驻集多选），If-Match 并发保存。 */
    var L = CONFIG_LIMITS
    function getPath(obj, path) {
      let cur = obj
      for (const key of path.split('.')) {
        if (typeof cur !== 'object' || cur === null) return void 0
        cur = cur[key]
      }
      return cur
    }
    function asText(v) {
      if (typeof v === 'string') return v
      if (typeof v === 'number' || typeof v === 'boolean') return String(v)
      return ''
    }
    function setPath(obj, path, value) {
      const next = JSON.parse(JSON.stringify(obj))
      const parts = path.split('.')
      let cur = next
      for (let i = 0; i < parts.length - 1; i += 1) {
        const key = parts[i]
        if (typeof cur[key] !== 'object' || cur[key] === null) cur[key] = {}
        cur = cur[key]
      }
      cur[parts[parts.length - 1]] = value
      return next
    }
    var NUM_SPECS = [
      {
        path: 'maxPoolTools',
        min: L.maxPoolTools.min,
        max: L.maxPoolTools.max,
        integer: true,
      },
      {
        path: 'maxBaseTools',
        min: L.maxBaseTools.min,
        max: L.maxBaseTools.max,
        integer: true,
      },
      {
        path: 'maxActiveTools',
        min: L.maxActiveTools.min,
        max: L.maxActiveTools.max,
        integer: true,
      },
      {
        path: 'maxActiveTokens',
        min: L.maxActiveTokens.min,
        max: L.maxActiveTokens.max,
        integer: true,
      },
      {
        path: 'maxUnlockPerStep',
        min: L.maxUnlockPerStep.min,
        max: L.maxUnlockPerStep.max,
        integer: true,
      },
      {
        path: 'promoteAfterCalls',
        min: L.promoteAfterCalls.min,
        max: L.promoteAfterCalls.max,
        integer: true,
      },
      {
        path: 'dynamicBudgetReserveRatio',
        min: L.dynamicBudgetReserveRatio.min,
        max: L.dynamicBudgetReserveRatio.max,
        integer: false,
      },
      {
        path: 'tokenWarnRatio',
        min: L.tokenWarnRatio.min,
        max: L.tokenWarnRatio.max,
        integer: false,
      },
      {
        path: 'autoUnlockThreshold',
        min: L.autoUnlockThreshold.min,
        max: L.autoUnlockThreshold.max,
        integer: false,
      },
      {
        path: 'unlockCooldownSteps',
        min: L.unlockCooldownSteps.min,
        max: L.unlockCooldownSteps.max,
        integer: true,
      },
      {
        path: 'debounceMs',
        min: L.debounceMs.min,
        max: L.debounceMs.max,
        integer: true,
      },
      {
        path: 'maxSessions',
        min: L.maxSessions.min,
        max: L.maxSessions.max,
        integer: true,
      },
      {
        path: 'audit.retentionDays',
        min: L.audit.retentionDays.min,
        max: L.audit.retentionDays.max,
        integer: true,
      },
      {
        path: 'audit.maxEntries',
        min: L.audit.maxEntries.min,
        max: L.audit.maxEntries.max,
        integer: true,
      },
      {
        path: 'metrics.stepBufferSize',
        min: L.metrics.stepBufferSize.min,
        max: L.metrics.stepBufferSize.max,
        integer: true,
      },
      {
        path: 'metrics.churnWarnPer20Steps',
        min: L.metrics.churnWarnPer20Steps.min,
        max: L.metrics.churnWarnPer20Steps.max,
        integer: true,
      },
      {
        path: 'workspace.maxWorkspaces',
        min: L.workspace.maxWorkspaces.min,
        max: L.workspace.maxWorkspaces.max,
        integer: true,
      },
      {
        path: 'workspace.maxPinnedTools',
        min: L.workspace.maxPinnedTools.min,
        max: L.workspace.maxPinnedTools.max,
        integer: true,
      },
      {
        path: 'workspace.maxDeniedTools',
        min: L.workspace.maxDeniedTools.min,
        max: L.workspace.maxDeniedTools.max,
        integer: true,
      },
      {
        path: 'workspace.autoPull.minCalls',
        min: L.workspace.autoPull.minCalls.min,
        max: L.workspace.autoPull.minCalls.max,
        integer: true,
      },
      {
        path: 'workspace.autoPull.minSessions',
        min: L.workspace.autoPull.minSessions.min,
        max: L.workspace.autoPull.minSessions.max,
        integer: true,
      },
      {
        path: 'workspace.autoPull.windowDays',
        min: L.workspace.autoPull.windowDays.min,
        max: L.workspace.autoPull.windowDays.max,
        integer: true,
      },
      {
        path: 'workspace.autoPull.cooldownDays',
        min: L.workspace.autoPull.cooldownDays.min,
        max: L.workspace.autoPull.cooldownDays.max,
        integer: true,
      },
      {
        path: 'workspace.autoPull.maxPerWeek',
        min: L.workspace.autoPull.maxPerWeek.min,
        max: L.workspace.autoPull.maxPerWeek.max,
        integer: true,
      },
      {
        path: 'workspace.autoPull.idleDemoteDays',
        min: L.workspace.autoPull.idleDemoteDays.min,
        max: L.workspace.autoPull.idleDemoteDays.max,
        integer: true,
        positiveMin: L.workspace.autoPull.idleDemoteDays.minPositive,
      },
    ]
    /**
     * v1.10：输入期间允许数值字段承载原始字符串（修复受控 number 输入无法键入小数/清空的问题），
     * 保存前统一解析为数字并做范围/整数/0-or-minPositive 校验；返回错误路径不拼接用户输入以外的内容。
     */
    function normalizeNumberDraft(draft) {
      let next = draft
      for (const spec of NUM_SPECS) {
        const raw = getPath(draft, spec.path)
        let n
        if (typeof raw === 'number' && Number.isFinite(raw)) n = raw
        else if (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw)))
          n = Number(raw)
        else
          return {
            ok: false,
            error: `${spec.path}: ${t('gateway.config.numberInvalid', {
              field: spec.path,
              min: spec.min,
              max: spec.max,
              kind: t(
                spec.integer
                  ? 'gateway.config.numberKind.integer'
                  : 'gateway.config.numberKind.number',
              ),
            })}`,
          }
        if (spec.integer && !Number.isInteger(n))
          return {
            ok: false,
            error: `${spec.path}: ${t('gateway.config.numberInvalid', {
              field: spec.path,
              min: spec.min,
              max: spec.max,
              kind: t('gateway.config.numberKind.integer'),
            })}`,
          }
        if (n < spec.min || n > spec.max)
          return {
            ok: false,
            error: `${spec.path}: ${t('gateway.config.numberInvalid', {
              field: spec.path,
              min: spec.min,
              max: spec.max,
              kind: t(
                spec.integer
                  ? 'gateway.config.numberKind.integer'
                  : 'gateway.config.numberKind.number',
              ),
            })}`,
          }
        if (spec.positiveMin !== void 0 && n > 0 && n < spec.positiveMin)
          return {
            ok: false,
            error: `${spec.path}: 0 ${t('gateway.common.off')} / ${spec.positiveMin}–${spec.max}`,
          }
        if (typeof raw !== 'number' || raw !== n) next = setPath(next, spec.path, n)
      }
      const baseTools = getPath(next, 'baseTools')
      if (Array.isArray(baseTools) && baseTools.length > L.baseToolsMax)
        return {
          ok: false,
          error: t('gateway.config.baseToolsLimit', { max: L.baseToolsMax }),
        }
      return {
        ok: true,
        value: next,
      }
    }
    function ConfigPageImpl(props) {
      const [env, setEnv] = useS(null)
      const [draft, setDraft] = useS(null)
      const [error, setError] = useS(null)
      const [conflict, setConflict] = useS(false)
      const [saving, setSaving] = useS(false)
      const [localKey, setLocalKey] = useS(0)
      const [remoteRevision, setRemoteRevision] = useS(null)
      const [pool, setPool] = useS([])
      const [baseQuery, setBaseQuery] = useS('')
      const dirty = useM(
        () =>
          env !== null && draft !== null && JSON.stringify(env.config) !== JSON.stringify(draft),
        [env, draft],
      )
      const envRef = useR(null)
      envRef.current = env
      const dirtyRef = useR(false)
      dirtyRef.current = dirty
      const savingRef = useR(false)
      const conflictRef = useR(false)
      conflictRef.current = conflict
      const overwriteRef = useR(false)
      const forceNextRef = useR(false)
      const envSigRef = useR('')
      const poolSigRef = useR('')
      useE(() => {
        const ctrl = new AbortController()
        const overwrite = overwriteRef.current
        const force = forceNextRef.current
        overwriteRef.current = false
        forceNextRef.current = false
        apiGet(API.config, {
          signal: ctrl.signal,
          force,
        })
          .then((res) => {
            const prev = envRef.current
            if (overwrite || !dirtyRef.current || prev === null) {
              const sig = JSON.stringify(res)
              if (!overwrite && prev !== null && sig === envSigRef.current) {
                setError(null)
                return
              }
              envSigRef.current = sig
              setEnv(res)
              setDraft(JSON.parse(JSON.stringify(res.config)))
              setError(null)
              setConflict(false)
              setRemoteRevision(null)
              return
            }
            setError(null)
            setRemoteRevision((cur) => (prev.revision !== res.revision ? res.revision : cur))
          })
          .catch((err) => {
            if (!isAborted(err)) setError(errorText(err).code)
          })
        return () => ctrl.abort()
      }, [props.refreshKey, localKey])
      useE(() => {
        const ctrl = new AbortController()
        apiGet(`${API.pool}?limit=500`, { signal: ctrl.signal })
          .then((list) => {
            const sig = JSON.stringify(list)
            if (sig === poolSigRef.current) return
            poolSigRef.current = sig
            setPool(list)
          })
          .catch(() => void 0)
        return () => ctrl.abort()
      }, [props.refreshKey])
      const reload = () => {
        overwriteRef.current = true
        forceNextRef.current = true
        setLocalKey((k) => k + 1)
      }
      const update = (path, value) => {
        setDraft((prev) => (prev === null ? prev : setPath(prev, path, value)))
      }
      const save = () => {
        if (!env || !draft || savingRef.current) return
        const checked = normalizeNumberDraft(draft)
        if (!checked.ok) {
          props.notify('error', t('gateway.config.invalid', { errors: checked.error }))
          return
        }
        savingRef.current = true
        setSaving(true)
        setDraft(checked.value)
        apiWrite('PUT', API.config, checked.value, { ifMatch: env.revision })
          .then((res) => {
            const nextEnv = {
              revision: res.revision,
              config: res.config,
              ...(res.persistence
                ? { persistence: { supported: res.persistence.supported === true } }
                : {}),
            }
            setEnv(nextEnv)
            envSigRef.current = JSON.stringify(nextEnv)
            setDraft(JSON.parse(JSON.stringify(res.config)))
            setConflict(false)
            setRemoteRevision(null)
            setError(null)
            const persisted = res.persistence?.persisted === true
            props.notify(
              persisted ? 'success' : 'info',
              persisted
                ? t('gateway.config.saved', { revision: res.revision })
                : t(
                    res.persistence?.reason === 'failed'
                      ? 'gateway.config.persistFailedToast'
                      : 'gateway.config.runtimeOnlyToast',
                  ),
            )
            for (const w of res.warnings ?? [])
              props.notify(
                'info',
                w === 'WORKSPACE_STORE_DIR_RESTART_REQUIRED'
                  ? t('gateway.config.warning.restartRequired')
                  : w,
              )
            if (persisted) {
              overwriteRef.current = true
              forceNextRef.current = true
              setLocalKey((k) => k + 1)
            }
          })
          .catch((err) => {
            const { code, errors } = errorText(err)
            if (code === 'GW-E-605') setConflict(true)
            else {
              const detail = errors && errors.length > 0 ? `${errors.slice(0, 3).join('; ')}` : code
              props.notify('error', t('gateway.config.invalid', { errors: detail }))
            }
          })
          .finally(() => {
            savingRef.current = false
            setSaving(false)
          })
      }
      const saveRef = useR(() => void 0)
      saveRef.current = save
      useE(() => {
        const onKey = (ev) => {
          if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
            ev.preventDefault()
            if (dirtyRef.current && !savingRef.current && !conflictRef.current) saveRef.current()
          }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [])
      if (error && !env)
        return h(ErrorBox, {
          code: error,
          onRetry: () => setLocalKey((k) => k + 1),
        })
      if (!env || !draft) return h(Skeleton, { cards: 3 })
      const boolField = (label, path) =>
        h(
          'label',
          {
            className: 'tg-field',
            key: path,
          },
          h('span', { className: 'tg-field-label' }, label),
          h('input', {
            type: 'checkbox',
            checked: getPath(draft, path) === true,
            onChange: (ev) => update(path, ev.target.checked),
          }),
        )
      const numField = (label, path, min, max, step = 1, hint = '') => {
        const rawValue = getPath(draft, path)
        const invalid =
          typeof rawValue !== 'number' &&
          !(
            typeof rawValue === 'string' &&
            rawValue.trim() !== '' &&
            Number.isFinite(Number(rawValue))
          )
        return h(
          'label',
          {
            className: 'tg-field',
            key: path,
          },
          h('span', { className: 'tg-field-label' }, `${label}（${min}–${max}）`),
          h('input', {
            className: invalid ? 'tg-input tg-input--invalid' : 'tg-input',
            type: 'number',
            inputMode: step === 1 ? 'numeric' : 'decimal',
            min,
            max,
            step,
            value: asText(rawValue),
            'aria-invalid': invalid ? 'true' : void 0,
            onChange: (ev) => {
              update(path, ev.target.value)
            },
            onBlur: (ev) => {
              const text = ev.target.value.trim()
              if (text === '') return
              const n = Number(text)
              if (Number.isFinite(n)) update(path, n)
            },
          }),
          hint ? h('span', { className: 'tg-inline-note' }, hint) : null,
        )
      }
      const selectField = (label, path, options) =>
        h(
          'label',
          {
            className: 'tg-field',
            key: path,
          },
          h('span', { className: 'tg-field-label' }, label),
          h(
            'select',
            {
              className: 'tg-select',
              value: asText(getPath(draft, path)),
              onChange: (ev) => update(path, ev.target.value),
            },
            options.map((opt) =>
              h(
                'option',
                {
                  key: opt,
                  value: opt,
                },
                opt,
              ),
            ),
          ),
        )
      const textField = (label, path, placeholder = '') =>
        h(
          'label',
          {
            className: 'tg-field',
            key: path,
          },
          h('span', { className: 'tg-field-label' }, label),
          h('input', {
            className: 'tg-input',
            value: asText(getPath(draft, path)),
            placeholder,
            onChange: (ev) => update(path, ev.target.value),
          }),
        )
      const baseTools = Array.isArray(getPath(draft, 'baseTools'))
        ? getPath(draft, 'baseTools')
        : []
      const filteredNames = pool
        .map((p) => p.name)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
        .filter(
          (n) =>
            baseQuery.trim() === '' || n.toLowerCase().includes(baseQuery.trim().toLowerCase()),
        )
      const toggleBase = (name) => {
        if (!baseTools.includes(name) && baseTools.length >= L.baseToolsMax) {
          props.notify('error', t('gateway.config.baseToolsLimit', { max: L.baseToolsMax }))
          return
        }
        const next = baseTools.includes(name)
          ? baseTools.filter((n) => n !== name)
          : [...baseTools, name]
        update('baseTools', next)
      }
      const readonly = (path) =>
        h(
          'div',
          {
            className: 'tg-field',
            key: `ro-${path}`,
            style: { gridColumn: '1 / -1' },
          },
          h('span', { className: 'tg-field-label' }, `${path} · ${t('gateway.config.readonly')}`),
          h('pre', { className: 'tg-pre' }, JSON.stringify(getPath(draft, path) ?? {}, null, 2)),
        )
      return h(
        'div',
        null,
        error
          ? h(
              'div',
              {
                className: 'tg-banner',
                role: 'alert',
              },
              h('span', null, t('gateway.config.loadError', { code: error })),
              h(
                Button,
                {
                  key: 'retry',
                  variant: 'default',
                  onClick: () => setLocalKey((k) => k + 1),
                },
                t('gateway.config.retry'),
              ),
            )
          : null,
        env.persistence?.supported === false
          ? h(
              'div',
              {
                className: 'tg-banner tg-banner--info',
                role: 'status',
              },
              h('span', null, t('gateway.config.runtimeOnly')),
            )
          : null,
        conflict
          ? h(
              'div',
              {
                className: 'tg-banner',
                role: 'alert',
              },
              h('span', null, t('gateway.config.conflict')),
              h(
                Button,
                {
                  key: 'reload',
                  variant: 'default',
                  onClick: reload,
                },
                t('gateway.config.reload'),
              ),
            )
          : remoteRevision !== null
            ? h(
                'div',
                {
                  className: 'tg-banner tg-banner--info',
                  role: 'status',
                },
                h('span', null, t('gateway.config.remoteChanged', { revision: remoteRevision })),
                h(
                  Button,
                  {
                    key: 'reload',
                    variant: 'default',
                    onClick: reload,
                  },
                  t('gateway.config.reload'),
                ),
              )
            : null,
        h(
          Card,
          {
            title: t('gateway.config.title'),
            actions: h(
              Badge,
              { kind: 'info' },
              t('gateway.config.revision', { revision: env.revision }),
            ),
          },
          h(
            'div',
            { className: 'tg-form-grid' },
            h(
              Card,
              { title: t('gateway.config.group.basic') },
              boolField('enabled', 'enabled'),
              selectField('mode', 'mode', ['scope-restrict', 'dispatch-proxy', 'observe-only']),
              getPath(draft, 'mode') === 'dispatch-proxy'
                ? h(
                    'p',
                    { className: 'tg-inline-note' },
                    t('gateway.config.mode.dispatchProxyNote'),
                  )
                : null,
              selectField('failMode', 'failMode', ['open', 'closed']),
              selectField('admissionPolicy', 'admissionPolicy', ['open', 'legacy-cap']),
              h('p', { className: 'tg-inline-note' }, t('gateway.config.admissionPolicy.note')),
              selectField('unmanagedPolicy', 'unmanagedPolicy', [
                'progressive',
                'pass-through',
                'deny',
              ]),
              getPath(draft, 'unmanagedPolicy') === 'progressive'
                ? h(
                    'p',
                    { className: 'tg-inline-note' },
                    t('gateway.config.unmanagedPolicy.progressiveNote'),
                  )
                : null,
              boolField('discoveryToolEnabled', 'discoveryToolEnabled'),
              boolField('autoBaseEnabled', 'autoBaseEnabled'),
              boolField('presetAwareEnabled', 'presetAwareEnabled'),
              h('p', { className: 'tg-inline-note' }, t('gateway.config.presetAware.note')),
              numField('maxPoolTools', 'maxPoolTools', L.maxPoolTools.min, L.maxPoolTools.max),
            ),
            h(
              Card,
              { title: t('gateway.config.group.base') },
              numField('maxBaseTools', 'maxBaseTools', L.maxBaseTools.min, L.maxBaseTools.max),
              boolField('allowEmptyBase', 'allowEmptyBase'),
              boolField('dynamicBaseEnabled', 'dynamicBaseEnabled'),
              numField(
                'promoteAfterCalls',
                'promoteAfterCalls',
                L.promoteAfterCalls.min,
                L.promoteAfterCalls.max,
              ),
              h('p', { className: 'tg-inline-note' }, t('gateway.config.dynamicBase.note')),
              h(
                'div',
                {
                  className: 'tg-field',
                  style: { gridColumn: '1 / -1' },
                },
                h(
                  'span',
                  { className: 'tg-field-label' },
                  `baseTools（${baseTools.length}/${L.baseToolsMax}）`,
                ),
                h(
                  'div',
                  { className: 'tg-row-actions' },
                  baseTools.map((name) =>
                    h(
                      'button',
                      {
                        key: name,
                        type: 'button',
                        className: 'tg-ws-pill',
                        'aria-pressed': true,
                        onClick: () => toggleBase(name),
                      },
                      `${name} ×`,
                    ),
                  ),
                ),
                h('input', {
                  className: 'tg-input',
                  placeholder: 'search tools…',
                  value: baseQuery,
                  onChange: (ev) => setBaseQuery(ev.target.value),
                }),
                h(
                  'div',
                  {
                    className: 'tg-chips',
                    style: {
                      maxHeight: '120px',
                      overflow: 'auto',
                      marginTop: '4px',
                    },
                  },
                  filteredNames.map((name) =>
                    h(
                      'label',
                      {
                        key: name,
                        className: 'tg-chip',
                      },
                      h('input', {
                        type: 'checkbox',
                        checked: baseTools.includes(name),
                        onChange: () => toggleBase(name),
                      }),
                      name,
                    ),
                  ),
                ),
              ),
            ),
            h(
              Card,
              { title: t('gateway.config.group.budget') },
              h(
                'p',
                { className: 'tg-inline-note' },
                getPath(draft, 'admissionPolicy') === 'legacy-cap'
                  ? t('gateway.config.dynamicBudget.note')
                  : t('gateway.config.admissionPolicy.note'),
              ),
              h(
                'details',
                {
                  open: getPath(draft, 'admissionPolicy') === 'legacy-cap',
                  style: {
                    gridColumn: '1 / -1',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '8px',
                  },
                },
                h(
                  'summary',
                  {
                    className: 'tg-section-title',
                    style: { cursor: 'pointer' },
                  },
                  t('gateway.config.budgetLegacySummary'),
                ),
                numField(
                  'maxActiveTools',
                  'maxActiveTools',
                  L.maxActiveTools.min,
                  L.maxActiveTools.max,
                ),
                numField(
                  'maxActiveTokens',
                  'maxActiveTokens',
                  L.maxActiveTokens.min,
                  L.maxActiveTokens.max,
                ),
                numField(
                  'maxUnlockPerStep',
                  'maxUnlockPerStep',
                  L.maxUnlockPerStep.min,
                  L.maxUnlockPerStep.max,
                ),
                numField(
                  'tokenWarnRatio',
                  'tokenWarnRatio',
                  L.tokenWarnRatio.min,
                  L.tokenWarnRatio.max,
                  0.05,
                ),
                boolField('dynamicBudgetEnabled', 'dynamicBudgetEnabled'),
                numField(
                  'dynamicBudgetReserveRatio',
                  'dynamicBudgetReserveRatio',
                  L.dynamicBudgetReserveRatio.min,
                  L.dynamicBudgetReserveRatio.max,
                  0.05,
                ),
              ),
            ),
            h(
              Card,
              { title: t('gateway.config.group.filter') },
              boolField('filterEnabled', 'filterEnabled'),
              selectField('filterMode', 'filterMode', ['rules', 'rules+keywords']),
              boolField('autoUnlock', 'autoUnlock'),
              numField(
                'autoUnlockThreshold',
                'autoUnlockThreshold',
                L.autoUnlockThreshold.min,
                L.autoUnlockThreshold.max,
                0.05,
              ),
              numField(
                'unlockCooldownSteps',
                'unlockCooldownSteps',
                L.unlockCooldownSteps.min,
                L.unlockCooldownSteps.max,
              ),
              readonly('synonyms'),
              readonly('toolKeywords'),
            ),
            h(
              Card,
              { title: t('gateway.config.group.host') },
              boolField('guardEnabled', 'guardEnabled'),
              selectField('fallbackGuard', 'fallbackGuard', ['pre-execute', 'none']),
              selectField('ptcPolicy', 'ptcPolicy', ['relax', 'ignore']),
              numField('debounceMs', 'debounceMs', L.debounceMs.min, L.debounceMs.max),
              numField('maxSessions', 'maxSessions', L.maxSessions.min, L.maxSessions.max),
              boolField('statusToolEnabled', 'statusToolEnabled'),
            ),
            h(
              Card,
              { title: t('gateway.config.group.audit') },
              numField(
                'audit.retentionDays',
                'audit.retentionDays',
                L.audit.retentionDays.min,
                L.audit.retentionDays.max,
              ),
              numField(
                'audit.maxEntries',
                'audit.maxEntries',
                L.audit.maxEntries.min,
                L.audit.maxEntries.max,
              ),
              boolField('audit.logToHost', 'audit.logToHost'),
              numField(
                'metrics.stepBufferSize',
                'metrics.stepBufferSize',
                L.metrics.stepBufferSize.min,
                L.metrics.stepBufferSize.max,
              ),
              numField(
                'metrics.churnWarnPer20Steps',
                'metrics.churnWarnPer20Steps',
                L.metrics.churnWarnPer20Steps.min,
                L.metrics.churnWarnPer20Steps.max,
              ),
            ),
            h(
              Card,
              { title: t('gateway.config.group.workspace') },
              boolField('workspace.enabled', 'workspace.enabled'),
              selectField('workspace.matchMode', 'workspace.matchMode', [
                'exact',
                'nearest-ancestor',
              ]),
              textField('workspace.storeDir', 'workspace.storeDir'),
              numField(
                'workspace.maxWorkspaces',
                'workspace.maxWorkspaces',
                L.workspace.maxWorkspaces.min,
                L.workspace.maxWorkspaces.max,
              ),
              numField(
                'workspace.maxPinnedTools',
                'workspace.maxPinnedTools',
                L.workspace.maxPinnedTools.min,
                L.workspace.maxPinnedTools.max,
              ),
              numField(
                `workspace.maxDeniedTools（生效 ≤${PROFILE_MAX_DENIED}）`,
                'workspace.maxDeniedTools',
                L.workspace.maxDeniedTools.min,
                L.workspace.maxDeniedTools.max,
              ),
              selectField('workspace.applyMode', 'workspace.applyMode', [
                'next-session',
                'immediate',
              ]),
              selectField('workspace.autoPull.mode', 'workspace.autoPull.mode', [
                'off',
                'suggest',
                'auto',
              ]),
              numField(
                'workspace.autoPull.minCalls',
                'workspace.autoPull.minCalls',
                L.workspace.autoPull.minCalls.min,
                L.workspace.autoPull.minCalls.max,
              ),
              numField(
                'workspace.autoPull.minSessions',
                'workspace.autoPull.minSessions',
                L.workspace.autoPull.minSessions.min,
                L.workspace.autoPull.minSessions.max,
              ),
              numField(
                'workspace.autoPull.windowDays',
                'workspace.autoPull.windowDays',
                L.workspace.autoPull.windowDays.min,
                L.workspace.autoPull.windowDays.max,
              ),
              numField(
                'workspace.autoPull.cooldownDays',
                'workspace.autoPull.cooldownDays',
                L.workspace.autoPull.cooldownDays.min,
                L.workspace.autoPull.cooldownDays.max,
              ),
              numField(
                'workspace.autoPull.maxPerWeek',
                'workspace.autoPull.maxPerWeek',
                L.workspace.autoPull.maxPerWeek.min,
                L.workspace.autoPull.maxPerWeek.max,
              ),
              numField(
                'workspace.autoPull.idleDemoteDays',
                'workspace.autoPull.idleDemoteDays',
                L.workspace.autoPull.idleDemoteDays.min,
                L.workspace.autoPull.idleDemoteDays.max,
                1,
                t('gateway.config.idleDemoteNote'),
              ),
            ),
          ),
          h(
            'div',
            { className: 'tg-savebar' },
            h(
              Button,
              {
                variant: 'primary',
                disabled: !dirty || saving || conflict,
                onClick: save,
              },
              t('gateway.config.save'),
            ),
            h(
              'span',
              { className: 'tg-savebar-hint' },
              dirty ? t('gateway.ws.save.paused') : t('gateway.overview.ws.normal'),
            ),
            h(
              Button,
              {
                variant: 'default',
                disabled: !dirty || saving,
                onClick: () => setDraft(JSON.parse(JSON.stringify(env.config))),
              },
              t('gateway.action.reset'),
            ),
          ),
        ),
      )
    }
    var ConfigPage = memo(ConfigPageImpl)
    // src/client/app.ts
    /** 面板外壳：顶部状态条（启用/模式/降级/会话选择器/刷新）、六标签页、2s 轮询与退避、Toast。 */
    var TABS = ['overview', 'workspaces', 'pool', 'session', 'audit', 'config']
    var GITHUB_REPO_URL = 'https://github.com/xuanyuanchumo/dsh-plugin-anicgate'
    /** 页面数据静默同步周期（手动刷新仍立即生效）；状态条保持 2s 轮询。 */
    var PAGE_SYNC_MS = 15e3
    function App() {
      const [status, setStatus] = useS(null)
      const [error, setError] = useS(null)
      const [failCount, setFailCount] = useS(0)
      const [tick, setTick] = useS(0)
      const [reloadKey, setReloadKey] = useS(0)
      const [tab, setTab] = useS('overview')
      const [auditSeed, setAuditSeed] = useS({ nonce: 0 })
      const [sessionIdx, setSessionIdx] = useS('')
      const [toast, setToast] = useS(null)
      const [refreshing, setRefreshing] = useS(false)
      const [retryIn, setRetryIn] = useS(0)
      const [, setLocaleTick] = useS(0)
      useE(() => subscribeLocaleChange(() => setLocaleTick((n) => n + 1)), [])
      const failRef = useR(0)
      const toastSeq = useR(0)
      const toastTimer = useR(null)
      const lastManual = useR(0)
      const statusSigRef = useR('')
      const notify = useC((kind, text) => {
        toastSeq.current += 1
        const id = toastSeq.current
        setToast({
          id,
          kind,
          text,
        })
        if (toastTimer.current) clearTimeout(toastTimer.current)
        if (kind === 'success')
          toastTimer.current = setTimeout(() => {
            setToast((prev) => (prev && prev.id === id ? null : prev))
          }, 3e3)
      }, [])
      useE(
        () => () => {
          if (toastTimer.current) clearTimeout(toastTimer.current)
        },
        [],
      )
      useE(() => {
        let cancelled = false
        let timer = null
        const ctrl = new AbortController()
        const clear = () => {
          if (timer !== null) {
            clearTimeout(timer)
            timer = null
          }
        }
        const schedule = (ms) => {
          if (cancelled) return
          clear()
          timer = setTimeout(run, ms)
        }
        const run = () => {
          if (cancelled) return
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
          const query = sessionIdx !== '' ? `?session=${encodeURIComponent(sessionIdx)}` : ''
          apiGet(`${API.status}${query}`, { signal: ctrl.signal })
            .then((st) => {
              if (cancelled) return
              let sig = ''
              try {
                sig = JSON.stringify(st)
              } catch {
                sig = ''
              }
              if (sig === '' || sig !== statusSigRef.current) {
                statusSigRef.current = sig
                setStatus(st)
              }
              setError(null)
              failRef.current = 0
              setFailCount(0)
              schedule(2e3)
            })
            .catch((err) => {
              if (cancelled || isAborted(err)) return
              const code = errorText(err).code
              if (code === 'GW-E-504' && sessionIdx !== '') {
                setSessionIdx('')
                return
              }
              setError(code)
              failRef.current += 1
              const fails = failRef.current
              setFailCount(fails)
              const delay = fails >= 3 ? Math.min(3e4, 2e3 * Math.pow(2, fails - 3)) : 2e3
              schedule(delay)
            })
            .finally(() => {
              if (!cancelled) setRefreshing(false)
            })
        }
        const onVisibility = () => {
          if (typeof document === 'undefined') return
          if (document.visibilityState === 'visible') {
            clear()
            run()
            setTick((v) => v + 1)
          } else clear()
        }
        if (typeof document !== 'undefined')
          document.addEventListener('visibilitychange', onVisibility)
        run()
        return () => {
          cancelled = true
          clear()
          ctrl.abort()
          if (typeof document !== 'undefined')
            document.removeEventListener('visibilitychange', onVisibility)
        }
      }, [sessionIdx, reloadKey])
      useE(() => {
        const timer = setInterval(() => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
          setTick((v) => v + 1)
        }, PAGE_SYNC_MS)
        return () => clearInterval(timer)
      }, [])
      useE(() => {
        const ms = status?.gateway.degradedRetryInMs ?? 0
        if (ms <= 0) {
          setRetryIn(0)
          return
        }
        setRetryIn(Math.ceil(ms / 1e3))
        const timer = setInterval(() => setRetryIn((s) => (s > 0 ? s - 1 : 0)), 1e3)
        return () => clearInterval(timer)
      }, [status?.gateway.degradedRetryInMs, status?.gateway.degraded])
      const manualRefresh = () => {
        const now = Date.now()
        if (now - lastManual.current < 500) return
        lastManual.current = now
        setRefreshing(true)
        setReloadKey((k) => k + 1)
        setTick((v) => v + 1)
      }
      const goTab = useC(
        (id) => {
          if (id === tab) return
          if (id === 'audit')
            setAuditSeed((prev) => ({
              tool: void 0,
              nonce: prev.nonce + 1,
            }))
          setTab(id)
        },
        [tab],
      )
      const openAudit = useC((tool) => {
        setAuditSeed((prev) => ({
          tool,
          nonce: prev.nonce + 1,
        }))
        setTab('audit')
      }, [])
      const goOverview = useC((next) => goTab(next), [goTab])
      const goFromWorkspaces = useC((next) => goTab(next), [goTab])
      const goPool = useC(() => goTab('pool'), [goTab])
      const goWorkspaces = useC(() => goTab('workspaces'), [goTab])
      const onSessionChange = useC((next) => {
        setSessionIdx(next)
        setTick((v) => v + 1)
      }, [])
      const onTabKeyDown = (ev, current) => {
        const idx = TABS.indexOf(current)
        let next = -1
        if (ev.key === 'ArrowRight') next = (idx + 1) % TABS.length
        else if (ev.key === 'ArrowLeft') next = (idx - 1 + TABS.length) % TABS.length
        else if (ev.key === 'Home') next = 0
        else if (ev.key === 'End') next = TABS.length - 1
        if (next < 0) return
        ev.preventDefault()
        const id = TABS[next]
        goTab(id)
        const el = typeof document !== 'undefined' ? document.getElementById(`tg-tab-${id}`) : null
        if (el) el.focus()
      }
      const gw = status?.gateway
      const ghVersion = gw?.version ?? ''
      const lost = failCount >= 3
      const effectiveMode = gw?.effectiveMode ?? gw?.mode
      const liveRef = useR({
        sig: '',
        text: '',
      })
      if (gw) {
        const liveSig = `${gw.version}|${gw.enabled}|${gw.mode}|${effectiveMode ?? ''}|${gw.degraded}|${gw.degradedReason ?? ''}|${lost}|${status?.sessions.length ?? 0}|${status?.session?.activeSet?.length ?? 0}|${error ?? ''}`
        if (liveSig !== liveRef.current.sig) {
          liveRef.current.sig = liveSig
          let text
          if (lost) text = t('gateway.conn.lost')
          else if (gw.degraded)
            text = t('gateway.degraded.title', { reason: gw.degradedReason ?? 'UNKNOWN' })
          else if (error) text = t('gateway.error.code', { code: error })
          else
            text = t('gateway.a11y.status', {
              version: gw.version,
              sessions: status?.sessions.length ?? 0,
              active: status?.session?.activeSet?.length ?? 0,
            })
          liveRef.current.text = text
        }
      }
      const defaultSessionIdx = status?.sessions[0]?.index ?? ''
      const pickDefaultSession = useC(() => {
        if (defaultSessionIdx !== '') {
          setSessionIdx(defaultSessionIdx)
          setTick((v) => v + 1)
        }
      }, [defaultSessionIdx])
      let content
      if (!status)
        content = error
          ? h(ErrorBox, {
              code: error,
              onRetry: manualRefresh,
            })
          : h(Skeleton, { cards: 4 })
      else if (tab === 'overview')
        content = h(OverviewPage, {
          status,
          refreshKey: tick,
          onNavigate: goOverview,
        })
      else if (tab === 'workspaces')
        content = h(WorkspacesPage, {
          refreshKey: tick,
          status,
          notify,
          onNavigate: goFromWorkspaces,
        })
      else if (tab === 'pool')
        content = h(PoolPage, {
          refreshKey: tick,
          sessionIdx,
          defaultSessionIdx,
          onPickSession: defaultSessionIdx !== '' ? pickDefaultSession : void 0,
          onOpenAudit: openAudit,
          onOpenWorkspaces: goWorkspaces,
          notify,
        })
      else if (tab === 'session')
        content = h(SessionPage, {
          status,
          onNavigate: goFromWorkspaces,
        })
      else if (tab === 'audit')
        content = h(AuditPage, {
          key: `audit-${auditSeed.nonce}`,
          refreshKey: tick,
          initialTool: auditSeed.tool,
          onOpenPool: goPool,
          notify,
        })
      else
        content = h(ConfigPage, {
          refreshKey: tick,
          notify,
        })
      return h(
        'div',
        { className: 'tg-root' },
        h(
          'header',
          { className: 'tg-header' },
          h('h2', { className: 'tg-title' }, t('app.title')),
          h('span', { className: 'tg-subtitle' }, t('app.subtitle')),
          gw
            ? h(
                Badge,
                { kind: gw.enabled ? 'success' : 'muted' },
                gw.enabled ? t('gateway.state.enabled') : t('gateway.state.disabled'),
              )
            : null,
          gw
            ? h(
                Badge,
                {
                  kind: effectiveMode === 'scope-restrict' ? 'info' : 'warning',
                  title:
                    effectiveMode && effectiveMode !== gw.mode
                      ? t('gateway.mode.fallback', { mode: t(`gateway.mode.${effectiveMode}`) })
                      : void 0,
                },
                effectiveMode && effectiveMode !== gw.mode
                  ? `${t(`gateway.mode.${gw.mode}`)} → ${t(`gateway.mode.${effectiveMode}`)}`
                  : t(`gateway.mode.${gw.mode}`),
              )
            : null,
          h('span', { className: 'tg-spacer' }),
          h(
            'label',
            {
              className: 'tg-muted',
              htmlFor: 'tg-session-select',
            },
            `${t('gateway.session.label')} `,
          ),
          h(
            'select',
            {
              id: 'tg-session-select',
              className: 'tg-select',
              value: sessionIdx,
              onChange: (ev) => onSessionChange(ev.target.value),
            },
            h('option', { value: '' }, t('gateway.session.all')),
            (status?.sessions ?? []).map((s) =>
              h(
                'option',
                {
                  key: s.index,
                  value: s.index,
                },
                t('gateway.session.option', {
                  idx: s.index,
                  steps: s.steps,
                  active: s.activeCount,
                }),
              ),
            ),
            sessionIdx !== '' && !(status?.sessions ?? []).some((s) => s.index === sessionIdx)
              ? h('option', { value: sessionIdx }, sessionIdx)
              : null,
          ),
          h(
            Button,
            {
              key: 'refresh',
              variant: 'default',
              disabled: refreshing,
              onClick: manualRefresh,
            },
            refreshing ? '…' : t('gateway.nav.refresh'),
          ),
          h(
            'a',
            {
              key: 'github',
              className: 'tg-github-card',
              href: GITHUB_REPO_URL,
              target: '_blank',
              rel: 'noopener noreferrer',
              title: t('gateway.github.title'),
              'aria-label':
                ghVersion !== ''
                  ? t('gateway.github.ariaVersion', { version: ghVersion })
                  : t('gateway.github.aria'),
              'data-github-card': 'true',
              'data-github-version': ghVersion,
            },
            h(
              'span',
              {
                className: 'tg-github-card__icon',
                'aria-hidden': 'true',
              },
              h(GithubIcon, { size: 18 }),
            ),
            h(
              'span',
              { className: 'tg-github-card__text' },
              h('span', { className: 'tg-github-card__label' }, t('gateway.github.label')),
              h('span', { className: 'tg-github-card__repo' }, t('gateway.github.repo')),
            ),
            ghVersion !== ''
              ? h('span', { className: 'tg-github-card__version' }, `v${ghVersion}`)
              : null,
            h(
              'span',
              {
                className: 'tg-github-card__arrow',
                'aria-hidden': 'true',
              },
              h(ExternalLinkIcon, { size: 13 }),
            ),
          ),
        ),
        status?.gateway.degraded
          ? h(
              'div',
              {
                className: 'tg-banner',
                role: 'status',
              },
              h(
                'span',
                null,
                t('gateway.degraded.title', { reason: status.gateway.degradedReason ?? 'UNKNOWN' }),
              ),
              retryIn > 0
                ? h('span', null, `· ${t('gateway.degraded.retry', { sec: retryIn })}`)
                : null,
            )
          : null,
        lost
          ? h(
              'div',
              {
                className: 'tg-banner tg-banner--danger',
                role: 'status',
              },
              t('gateway.conn.lost'),
            )
          : error && status
            ? h(
                'div',
                {
                  className: 'tg-banner tg-banner--danger',
                  role: 'status',
                },
                t('gateway.error.code', { code: error }),
              )
            : null,
        h(
          'div',
          {
            className: 'tg-tabs',
            role: 'tablist',
            'aria-label': t('app.title'),
          },
          TABS.map((id) =>
            h(
              'button',
              {
                key: id,
                id: `tg-tab-${id}`,
                type: 'button',
                role: 'tab',
                className: 'tg-tab',
                'aria-selected': tab === id ? 'true' : 'false',
                'aria-controls': `tg-panel-${id}`,
                tabIndex: tab === id ? 0 : -1,
                onClick: () => goTab(id),
                onKeyDown: (ev) => onTabKeyDown(ev, id),
              },
              t(`gateway.tab.${id}`),
            ),
          ),
        ),
        h(
          'div',
          {
            id: `tg-panel-${tab}`,
            role: 'tabpanel',
            'aria-labelledby': `tg-tab-${tab}`,
            tabIndex: 0,
          },
          content,
        ),
        h(
          'div',
          {
            className: 'tg-sr-only',
            role: 'status',
            'aria-live': 'polite',
            'aria-atomic': 'true',
          },
          liveRef.current.text,
        ),
        h(ToastHost, {
          toast,
          onClose: () => setToast(null),
        }),
      )
    }
    // src/client/main.ts
    var NAMESPACE = 'dsh.tool-gateway'
    var PANEL_ID = 'tool-gateway'
    /** 模块级稳定图标组件：避免每次插件激活生成新的组件类型导致 React 重挂载。 */
    function GatewayPanellistIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 18
      return h(
        'span',
        {
          style: {
            width: size,
            height: size,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          },
        },
        h(GatewayIcon, { size: Math.max(12, size - 2) }),
      )
    }
    /** 模块级稳定主面板组件：Slot 注册物保持同一组件身份。 */
    function GatewayMainPanel() {
      return h(App)
    }
    function applyLocale(ctx, disposers) {
      const locale = ctx.locale
      if (!locale?.bind || !locale.getSnapshot) return
      let disposeDict
      try {
        disposeDict = locale.register?.(NAMESPACE, {
          zh: MESSAGES.zh,
          en: MESSAGES.en,
        })
      } catch {}
      try {
        setHostTranslator(locale.bind(NAMESPACE))
      } catch {
        setHostTranslator(null)
      }
      const sync = () => {
        try {
          setLocale(normalizeLocale(locale.getSnapshot?.()?.active))
        } catch {
          setLocale('zh')
        }
      }
      sync()
      if (locale.subscribe)
        try {
          const off = locale.subscribe(sync)
          if (typeof off === 'function') disposers.push(off)
        } catch {}
      if (typeof disposeDict === 'function') disposers.push(disposeDict)
    }
    function createClient(React) {
      initReact(React)
      function apply(rawCtx) {
        const ctx = typeof rawCtx === 'object' && rawCtx !== null ? rawCtx : {}
        const disposers = []
        try {
          applyLocale(ctx, disposers)
        } catch {
          setHostTranslator(null)
          setLocale('zh')
        }
        const slots = ctx.slots
        try {
          if (slots && typeof slots.register === 'function') {
            const sidebar = slots.inject?.('sidebar.panellist', () => {
              try {
                const dispose = slots.register?.(
                  {
                    name: 'sidebar.panellist',
                    id: PANEL_ID,
                    label: () => t('app.title'),
                    order: 64,
                  },
                  GatewayPanellistIcon,
                )
                if (typeof dispose === 'function') disposers.push(dispose)
              } catch {}
            })
            if (typeof sidebar === 'function') disposers.push(sidebar)
            const main = slots.inject?.('main', () => {
              try {
                const dispose = slots.register?.(
                  {
                    name: 'main',
                    key: PANEL_ID,
                  },
                  GatewayMainPanel,
                )
                if (typeof dispose === 'function') disposers.push(dispose)
              } catch {}
            })
            if (typeof main === 'function') disposers.push(main)
          }
        } catch {}
        return () => {
          for (const dispose of disposers.reverse())
            try {
              dispose()
            } catch {}
          disposers.length = 0
          setHostTranslator(null)
        }
      }
      return {
        inject: ['slots', 'layout', 'locale'],
        apply,
      }
    }
    exports.PANEL_CSS = PANEL_CSS
    exports.createClient = createClient
    return exports
  })({})

  window.__ModuleLoader__.load({
    id: 'dsh-plugin-anicgate',
    factory(require) {
      const React = require('react')
      return __DSH_PLUGIN_ANICGATE__.createClient(React)
    },
    // 官方 client-module-metadata（v0.2.2-rc.2+）：样式由宿主 DocumentStyles 统一安装/卸载，
    // 不再手工向 document.head 注入 <style>，并随热更新自动替换。
    meta: () => ({
      stylesheets: {
        'src/client/ui.ts': {
          text: () => __DSH_PLUGIN_ANICGATE__.PANEL_CSS,
        },
      },
    }),
  })
})()
