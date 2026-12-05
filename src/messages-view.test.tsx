import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlatformApi } from './api'
import type {
  EventDelivery,
  EventSource,
  EventSubscription,
  MessageChannel,
  PlatformEvent,
} from './message-contract'
import { MessagesView } from './messages-view'
import type { ScriptSummary } from './script-contract'
import type { TableSummary } from './table-contract'
import type { Project, Session } from './types'

const sampleProjects: Project[] = [
  {
    id: 'project_1',
    name: '核心服务',
    ownerId: 'user_1',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-04T00:00:00Z',
    myRole: 'owner',
  },
  {
    id: 'project_2',
    name: '只读项目',
    ownerId: 'user_other',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-04T00:00:00Z',
    myRole: 'viewer',
  },
]

const sampleSessions: Session[] = [
  {
    id: 'sess_ops_1',
    title: '值班排障助手',
    cwd: '/workspace/core',
    machineId: 'machine_1',
    harnessId: 'codex',
    status: 'idle',
    capabilities: { prompt: true, interrupt: true, permissions: true, resume: true, steer: true },
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-04T00:00:00Z',
  },
]

const sampleScripts: ScriptSummary[] = [
  {
    id: 'scr_notify_1',
    scope: 'project',
    projectId: 'project_1',
    ownerId: 'user_1',
    name: '告警归因脚本',
    description: '拉取日志并归类',
    runtime: 'python',
    executionMode: 'inline',
    concurrencyPolicy: 'queue',
    timeoutSeconds: 300,
    cronEnabled: false,
    version: 1,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-04T00:00:00Z',
  },
]

const ordersTable: TableSummary = {
  id: 'tbl_orders',
  scope: 'project',
  projectId: 'project_1',
  ownerId: 'user_1',
  name: '客户工单表',
  description: '追踪客户告警工单',
  primaryColId: 'col_title',
  schemaVersion: 1,
  revision: 3,
  rowEstimate: 12,
  columns: [
    { id: 'col_title', name: '工单标题', type: 'primary_text', ord: 0, unique: false, config: {} },
    { id: 'col_ticket_no', name: '工单号', type: 'text', ord: 1, unique: true, config: {} },
    {
      id: 'col_customer',
      name: '关联客户',
      type: 'relation',
      ord: 2,
      unique: false,
      config: { targetTableId: 'tbl_customers' },
    },
  ],
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-04T00:00:00Z',
}

const sampleSource: EventSource = {
  id: 'esrc_ci_1',
  scope: 'project',
  projectId: 'project_1',
  ownerId: 'user_1',
  name: '生产构建事件流',
  description: '汇聚 CI/CD 失败与外部监控告警',
  kind: 'custom',
  subscriptionCount: 0,
  eventCount: 0,
  createdAt: '2026-12-04T00:00:00Z',
  updatedAt: '2026-12-04T00:00:00Z',
}

const webhookChannel: MessageChannel = {
  id: 'ch_webhook_1',
  scope: 'personal',
  ownerId: 'user_1',
  name: 'GitHub Webhook',
  description: '接收仓库 push 与 workflow 事件',
  provider: 'webhook',
  inboundEnabled: true,
  outboundEnabled: true,
  status: 'connected',
  connected: true,
  webhookPath: '/api/v1/hooks/ch_webhook_1',
  config: {
    hasSecret: true,
    webhookUrl: 'https://hooks.example.test/ops',
  },
  lastReceivedAt: '2026-12-04T03:00:00Z',
  version: 2,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-04T03:00:00Z',
}

const feishuChannel: MessageChannel = {
  id: 'ch_feishu_1',
  scope: 'project',
  projectId: 'project_1',
  ownerId: 'user_1',
  name: '研发群飞书机器人',
  description: '通过长连接接收指令并播报告警',
  provider: 'feishu',
  inboundEnabled: true,
  outboundEnabled: true,
  status: 'connected',
  connected: true,
  config: {
    streamMode: true,
    appId: 'cli_a1b2c3d4',
    hasAppSecret: true,
    botWebhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo',
    hasBotSecret: true,
  },
  lastReceivedAt: '2026-12-04T03:30:00Z',
  version: 1,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-04T03:30:00Z',
}

const dingtalkChannel: MessageChannel = {
  id: 'ch_dingtalk_1',
  scope: 'project',
  projectId: 'project_1',
  ownerId: 'user_1',
  name: '值班钉钉机器人',
  description: '钉钉 Stream 监听',
  provider: 'dingtalk',
  inboundEnabled: true,
  outboundEnabled: false,
  status: 'error',
  connected: false,
  lastError: '鉴权失败：AppSecret 已过期',
  config: {
    streamMode: true,
    appId: 'ding_app_01',
    hasAppSecret: true,
  },
  version: 1,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-04T03:30:00Z',
}

const emailChannel: MessageChannel = {
  id: 'ch_email_1',
  scope: 'personal',
  ownerId: 'user_1',
  name: '运维告警邮箱',
  description: 'IMAP 收信 + SMTP 发信',
  provider: 'email',
  inboundEnabled: true,
  outboundEnabled: true,
  status: 'connected',
  connected: true,
  config: {
    imapHost: 'imap.example.test',
    imapPort: 993,
    imapUser: 'alerts@example.test',
    hasImapPassword: true,
    imapTls: true,
    smtpHost: 'smtp.example.test',
    smtpPort: 465,
    smtpUser: 'alerts@example.test',
    hasSmtpPassword: true,
    smtpFrom: 'alerts@example.test',
    defaultTo: 'oncall@example.test',
  },
  version: 1,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-04T03:30:00Z',
}

function makeApi(): PlatformApi {
  const api = new PlatformApi('https://controller.example')
  vi.spyOn(api, 'currentUser', 'get').mockReturnValue({
    id: 'user_1',
    name: 'Owner',
    email: 'owner@example.test',
  })
  return api
}

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value() {
      this.setAttribute('open', '')
    },
  })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value() {
      this.removeAttribute('open')
    },
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Phase 4 Messages module (Event Sources, Subscriptions & 4 Channels)', () => {
  it('creates a custom project Event Source from empty state', async () => {
    const api = makeApi()
    vi.spyOn(api, 'eventSources').mockResolvedValue({ sources: [] })
    vi.spyOn(api, 'channels').mockResolvedValue({ channels: [] })
    vi.spyOn(api, 'scripts').mockResolvedValue({ scripts: [] })
    vi.spyOn(api, 'eventSubscriptions').mockResolvedValue({ subscriptions: [] })
    vi.spyOn(api, 'sourceEvents').mockResolvedValue({ events: [] })

    const created: EventSource = {
      ...sampleSource,
      id: 'esrc_new_1',
      name: '发版变更通知',
      description: '统一汇总发布与回滚事件',
    }
    const createSpy = vi.spyOn(api, 'createEventSource').mockResolvedValue({ source: created })

    render(
      <MessagesView
        api={api}
        active
        tab="sources"
        projects={sampleProjects}
        sessions={sampleSessions}
        tables={[ordersTable]}
      />,
    )

    expect(screen.getByRole('heading', { level: 1, name: '事件源' })).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: /新建事件源/ })[0])

    const dialog = within(await screen.findByRole('dialog', { name: '新建事件源' }))
    fireEvent.click(dialog.getByRole('button', { name: /归属空间/ }))
    fireEvent.click(screen.getByRole('option', { name: /项目 · 核心服务/ }))
    fireEvent.change(dialog.getByLabelText(/事件源名称/), { target: { value: '发版变更通知' } })
    fireEvent.change(dialog.getByLabelText(/说明/), { target: { value: '统一汇总发布与回滚事件' } })
    fireEvent.click(dialog.getByRole('button', { name: '创建事件源' }))

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        scope: 'project',
        projectId: 'project_1',
        name: '发版变更通知',
        description: '统一汇总发布与回滚事件',
      })
    })
    expect(await screen.findByRole('heading', { level: 2, name: /发版变更通知/ })).toBeTruthy()
  })

  it('creates and configures all 4 channel types (webhook, feishu, dingtalk, email) and sends test messages', async () => {
    const api = makeApi()
    const feishuAppChannel: MessageChannel = {
      ...feishuChannel,
      config: { streamMode: true, appId: 'cli_a1b2c3d4', hasAppSecret: true },
    }
    vi.spyOn(api, 'eventSources').mockResolvedValue({ sources: [] })
    vi.spyOn(api, 'scripts').mockResolvedValue({ scripts: [] })
    vi.spyOn(api, 'channels').mockImplementation(async (params) => {
      if (params?.scope === 'personal') return { channels: [webhookChannel, emailChannel] }
      if (params?.projectId === 'project_1') return { channels: [feishuAppChannel, dingtalkChannel] }
      return { channels: [] }
    })

    const createdFeishu: MessageChannel = {
      ...feishuChannel,
      id: 'ch_feishu_new',
      name: '产品反馈飞书群',
    }
    const createChannelSpy = vi.spyOn(api, 'createChannel').mockResolvedValue({ channel: createdFeishu })
    const updateChannelSpy = vi.spyOn(api, 'updateChannel').mockImplementation(async (id, input) => {
      const base = [webhookChannel, feishuAppChannel, dingtalkChannel, emailChannel, createdFeishu].find((c) => c.id === id) ?? webhookChannel
      return {
        channel: {
          ...base,
          name: input.name ?? base.name,
          inboundEnabled: input.inboundEnabled ?? base.inboundEnabled,
          outboundEnabled: input.outboundEnabled ?? base.outboundEnabled,
          config: { ...base.config, ...(input.config ?? {}) },
          version: base.version + 1,
        },
      }
    })
    const testChannelSpy = vi.spyOn(api, 'testChannel').mockResolvedValue({ ok: true, message: '邮件测试发送成功' })

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })

    render(
      <MessagesView
        api={api}
        active
        tab="channels"
        projects={sampleProjects}
        sessions={sampleSessions}
        tables={[ordersTable]}
      />,
    )

    // 1. Webhook channel: copyable /api/v1/hooks/ch_... URL + secret + outbound webhook URL
    const hookInput = (await screen.findByLabelText('入站 Webhook URL')) as HTMLInputElement
    expect(hookInput.value).toBe('https://controller.example/api/v1/hooks/ch_webhook_1')
    fireEvent.click(screen.getByRole('button', { name: /复制地址/ }))
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('https://controller.example/api/v1/hooks/ch_webhook_1')
    })

    fireEvent.change(screen.getByLabelText('签名校验 Secret'), { target: { value: 'hmac-secret-999' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(updateChannelSpy).toHaveBeenCalledWith(
        'ch_webhook_1',
        expect.objectContaining({
          expectedVersion: 2,
          inboundEnabled: true,
          outboundEnabled: true,
          config: expect.objectContaining({ secret: 'hmac-secret-999' }),
        }),
      )
    })

    // 2. Feishu app bot: default and explicit test recipients
    fireEvent.click(screen.getByRole('option', { name: /研发群飞书机器人/ }))
    expect(((await screen.findByRole('switch', { name: /长连接 \/ Stream 模式/ })) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByLabelText('App ID') as HTMLInputElement).value).toBe('cli_a1b2c3d4')
    expect((screen.getByLabelText('群机器人 Webhook URL') as HTMLInputElement).value).toBe('')
    const feishuDefault = screen.getByLabelText('默认接收目标 (可选)') as HTMLInputElement
    expect(feishuDefault.placeholder).toBe('oc_群聊ID / ou_用户OpenID / 邮箱')
    fireEvent.change(feishuDefault, { target: { value: 'ou_oncall' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(updateChannelSpy).toHaveBeenCalledWith(
        'ch_feishu_1',
        expect.objectContaining({ config: expect.objectContaining({ defaultTo: 'ou_oncall' }) }),
      )
      expect(screen.getByRole('button', { name: '保存' }).hasAttribute('disabled')).toBe(false)
    })

    fireEvent.click(screen.getByRole('button', { name: /发送测试消息/ }))
    let feishuDialog = within(await screen.findByRole('dialog', { name: /发送测试消息/ }))
    const feishuTo = feishuDialog.getByLabelText(/接收目标/) as HTMLInputElement
    expect(feishuTo.type).toBe('text')
    expect(feishuTo.placeholder).toBe('ou_oncall')
    fireEvent.change(feishuTo, { target: { value: ' om_original ' } })
    fireEvent.click(feishuDialog.getByRole('button', { name: '发送测试消息' }))
    await waitFor(() => {
      expect(testChannelSpy).toHaveBeenLastCalledWith('ch_feishu_1', { text: expect.any(String), to: 'om_original' })
      expect(screen.queryByRole('dialog', { name: /发送测试消息/ })).toBeNull()
    })

    fireEvent.click(screen.getByRole('button', { name: /发送测试消息/ }))
    feishuDialog = within(await screen.findByRole('dialog', { name: /发送测试消息/ }))
    expect((feishuDialog.getByLabelText(/接收目标/) as HTMLInputElement).value).toBe('')
    fireEvent.click(feishuDialog.getByRole('button', { name: '发送测试消息' }))
    await waitFor(() => {
      expect(testChannelSpy).toHaveBeenLastCalledWith('ch_feishu_1', { text: expect.any(String) })
      expect(screen.queryByRole('dialog', { name: /发送测试消息/ })).toBeNull()
    })

    // 3. DingTalk channel: displays auth error banner & status badge
    fireEvent.click(screen.getByRole('option', { name: /值班钉钉机器人/ }))
    expect(await screen.findByText(/鉴权失败：AppSecret 已过期/)).toBeTruthy()
    expect(screen.getByRole('switch', { name: /长连接 \/ Stream 模式/ })).toBeTruthy()
    expect((screen.getByLabelText('默认接收目标 (可选)') as HTMLInputElement).placeholder).toBe('cid... 群会话ID')

    // 4. Email channel: IMAP/SMTP config + Send Test Message modal
    fireEvent.click(screen.getByRole('option', { name: /运维告警邮箱/ }))
    expect((await screen.findByLabelText('IMAP 服务器') as HTMLInputElement).value).toBe('imap.example.test')
    expect((screen.getByLabelText('SMTP 服务器') as HTMLInputElement).value).toBe('smtp.example.test')
    fireEvent.change(screen.getByLabelText('默认收件人 (To)'), { target: { value: 'sre@example.test' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(updateChannelSpy).toHaveBeenCalledWith(
        'ch_email_1',
        expect.objectContaining({
          config: expect.objectContaining({ defaultTo: 'sre@example.test' }),
        }),
      )
    })

    fireEvent.click(screen.getByRole('button', { name: /发送测试消息/ }))
    const testDialog = within(await screen.findByRole('dialog', { name: /发送测试消息/ }))
    fireEvent.change(testDialog.getByLabelText(/测试消息内容/), { target: { value: '冒烟测试内容' } })
    fireEvent.change(testDialog.getByLabelText(/收件人邮箱/), { target: { value: 'qa@example.test' } })
    fireEvent.click(testDialog.getByRole('button', { name: '发送测试消息' }))
    await waitFor(() => {
      expect(testChannelSpy).toHaveBeenCalledWith('ch_email_1', { text: '冒烟测试内容', to: 'qa@example.test' })
    })

    // 5. Create new Feishu channel via provider cards
    fireEvent.click(screen.getByRole('button', { name: /新建渠道/ }))
    const createDialog = within(await screen.findByRole('dialog', { name: '新建收发渠道' }))
    fireEvent.click(createDialog.getByRole('button', { name: /飞书机器人/ }))
    fireEvent.change(createDialog.getByLabelText(/渠道名称/), { target: { value: '产品反馈飞书群' } })
    fireEvent.click(createDialog.getByRole('button', { name: '创建渠道' }))
    await waitFor(() => {
      expect(createChannelSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'feishu',
          name: '产品反馈飞书群',
          inboundEnabled: true,
          outboundEnabled: true,
          config: { streamMode: true },
        }),
      )
    })
  })

  it('adds all 4 subscriber types (session, script, standard & mapped upsert table with relation key, and outbound channel)', async () => {
    const api = makeApi()
    vi.spyOn(api, 'eventSources').mockImplementation(async (params) =>
      params?.projectId === 'project_1' ? { sources: [sampleSource] } : { sources: [] },
    )
    vi.spyOn(api, 'channels').mockImplementation(async (params) =>
      params?.projectId === 'project_1' ? { channels: [feishuChannel] } : { channels: [] },
    )
    vi.spyOn(api, 'scripts').mockImplementation(async (params) =>
      params?.projectId === 'project_1' ? { scripts: sampleScripts } : { scripts: [] },
    )
    vi.spyOn(api, 'eventSubscriptions').mockResolvedValue({ subscriptions: [] })
    vi.spyOn(api, 'sourceEvents').mockResolvedValue({ events: [] })
    vi.spyOn(api, 'table').mockResolvedValue({
      table: ordersTable,
      permissions: { canWriteRows: true, canManageSchema: true, canShare: true },
    })

    let subCounter = 0
    const createSubSpy = vi.spyOn(api, 'createEventSubscription').mockImplementation(async (sourceId, input) => {
      subCounter += 1
      const sub: EventSubscription = {
        id: `esub_${subCounter}`,
        sourceId,
        name: input.name || `${input.targetKind}-${subCounter}`,
        enabled: input.enabled ?? true,
        targetKind: input.targetKind,
        targetId: input.targetId,
        targetName: input.targetId,
        filter: input.filter,
        tableMode: input.tableMode,
        upsertKeyColumn: input.upsertKeyColumn,
        columnMappings: input.columnMappings,
        messageTemplate: input.messageTemplate,
        createdAt: '2026-12-04T04:00:00Z',
        updatedAt: '2026-12-04T04:00:00Z',
      }
      return { subscription: sub }
    })

    const stdTableSpy = vi.spyOn(api, 'createStandardMessageTable').mockResolvedValue({
      table: {
        ...ordersTable,
        id: 'tbl_std_msg',
        name: '生产构建事件流 · 消息归档',
      },
      subscription: {
        id: 'esub_std',
        sourceId: 'esrc_ci_1',
        name: '标准消息入库',
        enabled: true,
        targetKind: 'table',
        targetId: 'tbl_std_msg',
        targetName: '生产构建事件流 · 消息归档',
        tableMode: 'append',
        createdAt: '2026-12-04T04:00:00Z',
        updatedAt: '2026-12-04T04:00:00Z',
      },
    })
    const onTablesChanged = vi.fn()

    render(
      <MessagesView
        api={api}
        active
        tab="sources"
        projects={sampleProjects}
        sessions={sampleSessions}
        tables={[ordersTable]}
        onTablesChanged={onTablesChanged}
      />,
    )

    await screen.findByRole('heading', { level: 2, name: /生产构建事件流/ })

    // 1. Add Session subscriber with keyword filter
    fireEvent.click(screen.getByRole('button', { name: /添加订阅/ }))
    let dialog = within(await screen.findByRole('dialog', { name: /添加订阅/ }))
    fireEvent.click(dialog.getByRole('button', { name: /目标会话/ }))
    fireEvent.click(screen.getByRole('option', { name: /值班排障助手/ }))
    fireEvent.change(dialog.getByLabelText(/关键词过滤/), { target: { value: 'P0' } })
    fireEvent.click(dialog.getByRole('button', { name: '添加订阅' }))

    await waitFor(() => {
      expect(createSubSpy).toHaveBeenCalledWith(
        'esrc_ci_1',
        expect.objectContaining({
          targetKind: 'session',
          targetId: 'sess_ops_1',
          filter: { keyword: 'P0' },
        }),
      )
    })

    // 2. Add Script subscriber
    fireEvent.click(screen.getByRole('button', { name: /添加订阅/ }))
    dialog = within(await screen.findByRole('dialog', { name: /添加订阅/ }))
    fireEvent.click(dialog.getByRole('button', { name: '执行脚本' }))
    fireEvent.click(dialog.getByRole('button', { name: /目标托管脚本/ }))
    fireEvent.click(screen.getByRole('option', { name: /告警归因脚本/ }))
    fireEvent.click(dialog.getByRole('button', { name: '添加订阅' }))

    await waitFor(() => {
      expect(createSubSpy).toHaveBeenCalledWith(
        'esrc_ci_1',
        expect.objectContaining({
          targetKind: 'script',
          targetId: 'scr_notify_1',
        }),
      )
    })

    // 3a. Add DataTable subscriber via 1-click Standard Message Table
    fireEvent.click(screen.getByRole('button', { name: /添加订阅/ }))
    dialog = within(await screen.findByRole('dialog', { name: /添加订阅/ }))
    fireEvent.click(dialog.getByRole('button', { name: '存入数据表格' }))
    fireEvent.click(dialog.getByRole('button', { name: '一键新建标准消息表' }))

    await waitFor(() => {
      expect(stdTableSpy).toHaveBeenCalledWith('esrc_ci_1')
      expect(onTablesChanged).toHaveBeenCalledTimes(1)
    })

    // 3b. Add DataTable subscriber mapped to existing table (upsert + unique column + JSON-path + relation key)
    fireEvent.click(screen.getByRole('button', { name: /添加订阅/ }))
    dialog = within(await screen.findByRole('dialog', { name: /添加订阅/ }))
    fireEvent.click(dialog.getByRole('button', { name: '存入数据表格' }))
    fireEvent.click(dialog.getByRole('button', { name: '映射到已有数据表格' }))
    fireEvent.click(dialog.getByRole('button', { name: /目标数据表格/ }))
    fireEvent.click(screen.getByRole('option', { name: /客户工单表/ }))
    fireEvent.click(dialog.getByRole('button', { name: /去重更新/ }))
    fireEvent.click(dialog.getByRole('button', { name: /唯一匹配列/ }))
    fireEvent.click(screen.getByRole('option', { name: '工单号' }))

    fireEvent.click(dialog.getByRole('button', { name: /添加列映射/ }))
    fireEvent.change(dialog.getByLabelText('映射 1 目标列'), { target: { value: 'col_customer' } })
    fireEvent.change(dialog.getByLabelText('映射 1 JSON 路径'), { target: { value: '$.payload.customerCode' } })
    fireEvent.change(dialog.getByLabelText('映射 1 关联键列'), { target: { value: 'code' } })
    fireEvent.click(dialog.getByRole('button', { name: '添加订阅' }))

    await waitFor(() => {
      expect(createSubSpy).toHaveBeenCalledWith(
        'esrc_ci_1',
        expect.objectContaining({
          targetKind: 'table',
          targetId: 'tbl_orders',
          tableMode: 'upsert',
          upsertKeyColumn: 'col_ticket_no',
          columnMappings: [
            { columnId: 'col_customer', jsonPath: '$.payload.customerCode', relationKeyColumn: 'code' },
          ],
        }),
      )
    })

    // 4. Add Outbound Channel subscriber with message template & JSON field filter
    fireEvent.click(screen.getByRole('button', { name: /添加订阅/ }))
    dialog = within(await screen.findByRole('dialog', { name: /添加订阅/ }))
    fireEvent.click(dialog.getByRole('button', { name: '转发到发送渠道' }))
    fireEvent.click(dialog.getByRole('button', { name: /目标发送渠道/ }))
    fireEvent.click(screen.getByRole('option', { name: /研发群飞书机器人/ }))
    fireEvent.change(dialog.getByLabelText('接收目标覆盖 (可选)'), { target: { value: ' ou_alerts ' } })
    fireEvent.change(dialog.getByLabelText(/消息模板/), { target: { value: '🚨 [{{source}}] {{summary}}' } })
    fireEvent.change(dialog.getByLabelText('过滤 JSON 字段路径'), { target: { value: '$.level' } })
    fireEvent.change(dialog.getByLabelText('过滤等值目标'), { target: { value: 'error' } })
    fireEvent.click(dialog.getByRole('button', { name: '添加订阅' }))

    await waitFor(() => {
      expect(createSubSpy).toHaveBeenCalledWith(
        'esrc_ci_1',
        expect.objectContaining({
          targetKind: 'channel',
          targetId: 'ch_feishu_1',
          targetConfig: { to: 'ou_alerts' },
          messageTemplate: '🚨 [{{source}}] {{summary}}',
          filter: { fieldPath: '$.level', equalsValue: 'error' },
        }),
      )
    })
  })

  it('emits test events, inspects JSON payload & hopCount/circuitBroken badge, and replays failed deliveries', async () => {
    const api = makeApi()
    const existingEvent: PlatformEvent = {
      id: 'evt_loop_1',
      sourceId: 'esrc_ci_1',
      summary: '递归告警已触发熔断',
      sender: 'ci-bot',
      hopCount: 5,
      circuitBroken: true,
      payload: { buildId: 404, level: 'error', reason: 'max_hops' },
      createdAt: '2026-12-04T04:10:00Z',
    }
    const deliveries: EventDelivery[] = [
      {
        id: 'del_ok',
        eventId: 'evt_loop_1',
        subscriptionId: 'esub_1',
        targetKind: 'table',
        targetId: 'tbl_orders',
        targetName: '客户工单表',
        status: 'succeeded',
        attempts: 1,
        createdAt: '2026-12-04T04:10:01Z',
        updatedAt: '2026-12-04T04:10:02Z',
      },
      {
        id: 'del_fail',
        eventId: 'evt_loop_1',
        subscriptionId: 'esub_2',
        targetKind: 'channel',
        targetId: 'ch_feishu_1',
        targetName: '研发群飞书机器人',
        status: 'failed',
        error: 'HTTP 502 upstream timeout',
        attempts: 3,
        createdAt: '2026-12-04T04:10:01Z',
        updatedAt: '2026-12-04T04:10:05Z',
      },
      {
        id: 'del_auth',
        eventId: 'evt_loop_1',
        subscriptionId: 'esub_3',
        targetKind: 'channel',
        targetId: 'ch_dingtalk_1',
        targetName: '值班钉钉机器人',
        status: 'paused_auth',
        error: 'AppSecret 鉴权失败',
        attempts: 1,
        createdAt: '2026-12-04T04:10:01Z',
        updatedAt: '2026-12-04T04:10:03Z',
      },
    ]
    const emittedEvent: PlatformEvent = {
      id: 'evt_test_2',
      sourceId: 'esrc_ci_1',
      summary: '手动冒烟事件 #99',
      sender: 'dashboard-test',
      hopCount: 0,
      circuitBroken: false,
      payload: { level: 'warn', ticket: 'INC-99' },
      createdAt: '2026-12-04T04:15:00Z',
    }

    vi.spyOn(api, 'eventSources').mockImplementation(async (params) =>
      params?.projectId === 'project_1' ? { sources: [sampleSource] } : { sources: [] },
    )
    vi.spyOn(api, 'channels').mockResolvedValue({ channels: [feishuChannel] })
    vi.spyOn(api, 'scripts').mockResolvedValue({ scripts: [] })
    vi.spyOn(api, 'eventSubscriptions').mockResolvedValue({ subscriptions: [] })
    vi.spyOn(api, 'sourceEvents').mockResolvedValue({ events: [existingEvent] })
    vi.spyOn(api, 'eventDetail').mockImplementation(async (id) => ({
      event: id === 'evt_test_2' ? emittedEvent : existingEvent,
      deliveries: id === 'evt_test_2' ? [] : deliveries,
    }))
    const replaySpy = vi.spyOn(api, 'replayEventDelivery').mockResolvedValue({
      delivery: { ...deliveries[1], status: 'succeeded', error: undefined, attempts: 4 },
    })
    const emitSpy = vi.spyOn(api, 'emitEvent').mockResolvedValue({ event: emittedEvent })

    render(
      <MessagesView
        api={api}
        active
        tab="sources"
        projects={sampleProjects}
        sessions={sampleSessions}
        tables={[ordersTable]}
      />,
    )

    await screen.findByRole('heading', { level: 2, name: /生产构建事件流/ })
    fireEvent.click(screen.getByRole('tab', { name: /事件流与投递记录/ }))

    // Inspect existing event: hopCount, circuitBroken badge, JSON payload, and 3 delivery statuses
    expect(await screen.findByText('Hop 5')).toBeTruthy()
    expect(screen.getByText('已熔断')).toBeTruthy()
    expect(screen.getByLabelText('事件 JSON Payload').textContent).toContain('"max_hops"')
    expect(screen.getByText('HTTP 502 upstream timeout')).toBeTruthy()
    expect(screen.getByText('授权暂停')).toBeTruthy()

    // Replay failed delivery
    fireEvent.click(screen.getByRole('button', { name: '重试投递 del_fail' }))
    await waitFor(() => {
      expect(replaySpy).toHaveBeenCalledWith('del_fail')
    })

    // Emit a new test event
    fireEvent.click(screen.getByRole('button', { name: /发送测试事件/ }))
    const emitDialog = within(await screen.findByRole('dialog', { name: /发送测试事件/ }))
    fireEvent.change(emitDialog.getByLabelText(/事件摘要/), { target: { value: '手动冒烟事件 #99' } })
    fireEvent.change(emitDialog.getByLabelText('JSON Payload'), { target: { value: '{"level":"warn","ticket":"INC-99"}' } })
    fireEvent.click(emitDialog.getByRole('button', { name: '发送测试事件' }))

    await waitFor(() => {
      expect(emitSpy).toHaveBeenCalledWith('esrc_ci_1', {
        summary: '手动冒烟事件 #99',
        sender: 'dashboard-test',
        payload: { level: 'warn', ticket: 'INC-99' },
      })
    })
    expect(await screen.findByText('手动冒烟事件 #99')).toBeTruthy()
  })
})
