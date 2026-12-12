export const MEMORY_TEXT = {
  zh: {
    settingsMemory: '记忆', memoryMode: '会话记忆', memoryDefault: '新会话默认模式',
    memoryOn: '记忆开启', memoryProject: '仅项目', memoryRead: '只读记忆', memoryOff: '无记忆',
    memoryLoading: '读取中…', memorySaving: '保存中…', memoryRefresh: '刷新',
    memoryInvalid: '记忆内容无效', memoryConflict: '记忆已在别处更改', memoryDuplicate: '记忆重复或已在别处更改', memoryStorage: '记忆存储异常',
    memoryUnavailable: '记忆不可用', memoryLimit: '已达记忆上限', memoryLocked: '此会话的记忆模式已锁定', memoryDenied: '无权访问记忆',
    memoryPersonalScope: '个人', memoryProjectScope: '项目', memoryDirectory: '项目目录', memoryChoose: '未选择项目', memoryNoProject: '暂无项目', memoryMissing: '原项目不可用',
    memoryExists: '该类别已有相同记忆', memoryProjectTitle: '项目记忆',
    memorySearch: '检索', memoryKind: '类别', memoryAll: '全部类别', memoryEmpty: '暂无记忆', memoryNoMatch: '无匹配记忆',
    memoryPreference: '偏好', memoryNote: '笔记', memoryDefinition: '定义与约定', memoryConclusion: '结论',
    memoryConjecture: '猜想', memoryFailure: '失败尝试', memoryQuestion: '待解决',
    memoryVerified: '已验证', memoryCandidate: '待核验', memoryVerify: '标为已验证', memoryUnverify: '撤销验证',
    memoryDowngrade: '保存后将撤销验证', memorySource: '来源', memoryManual: '手动添加', memoryUpdated: '最近修改',
    memoryAdd: '添加记忆', memoryModify: '编辑记忆', memoryBody: '正文', memoryEdit: '编辑',
    memorySave: '保存', memorySaved: '记忆已保存', memoryDefaultSaved: '默认模式已保存', memoryCancel: '取消',
    memoryDelete: '删除', memoryRemove: '确认删除', memoryDeleted: '记忆已删除', memoryDeletePrompt: '删除这条记忆？',
    memoryDiscard: '放弃修改', memoryKeep: '继续编辑', memoryDiscardPrompt: '放弃未保存的修改？',
  },
  en: {
    settingsMemory: 'Memory', memoryMode: 'Session memory', memoryDefault: 'Default for new sessions',
    memoryOn: 'Memory on', memoryProject: 'Project only', memoryRead: 'Read-only memory', memoryOff: 'No memory',
    memoryLoading: 'Loading…', memorySaving: 'Saving…', memoryRefresh: 'Refresh',
    memoryInvalid: 'Invalid memory', memoryConflict: 'Memory changed elsewhere', memoryDuplicate: 'Duplicate or changed memory', memoryStorage: 'Memory storage error',
    memoryUnavailable: 'Memory unavailable', memoryLimit: 'Memory limit reached', memoryLocked: 'Memory mode locked for this session', memoryDenied: 'Memory access denied',
    memoryPersonalScope: 'Personal', memoryProjectScope: 'Project', memoryDirectory: 'Project folder', memoryChoose: 'No project selected', memoryNoProject: 'No projects', memoryMissing: 'Original project unavailable',
    memoryExists: 'Already in this category', memoryProjectTitle: 'Project memory only',
    memorySearch: 'Search', memoryKind: 'Category', memoryAll: 'All categories', memoryEmpty: 'No memories', memoryNoMatch: 'No matches',
    memoryPreference: 'Preference', memoryNote: 'Note', memoryDefinition: 'Definition or convention', memoryConclusion: 'Conclusion',
    memoryConjecture: 'Conjecture', memoryFailure: 'Failed attempt', memoryQuestion: 'Open question',
    memoryVerified: 'Verified', memoryCandidate: 'Unverified', memoryVerify: 'Mark verified', memoryUnverify: 'Revoke verification',
    memoryDowngrade: 'Saving removes verification', memorySource: 'Source', memoryManual: 'Added manually', memoryUpdated: 'Last updated',
    memoryAdd: 'Add memory', memoryModify: 'Edit memory', memoryBody: 'Text', memoryEdit: 'Edit',
    memorySave: 'Save', memorySaved: 'Memory saved', memoryDefaultSaved: 'Default mode saved', memoryCancel: 'Cancel',
    memoryDelete: 'Delete', memoryRemove: 'Confirm deletion', memoryDeleted: 'Memory deleted', memoryDeletePrompt: 'Delete this memory?',
    memoryDiscard: 'Discard changes', memoryKeep: 'Keep editing', memoryDiscardPrompt: 'Discard unsaved changes?',
  },
}

export const MODES = { on: 'memoryOn', project: 'memoryProject', read: 'memoryRead', off: 'memoryOff' }
export const KINDS = {
  preference: 'memoryPreference', note: 'memoryNote', definition: 'memoryDefinition', conclusion: 'memoryConclusion',
  conjecture: 'memoryConjecture', failure: 'memoryFailure', question: 'memoryQuestion',
}
