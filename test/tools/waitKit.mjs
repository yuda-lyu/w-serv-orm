//waitKit.mjs: 時限與等候相關測試之共用工具: 可控之Promise、防懸置上限、計時器毫秒數之記錄、unhandledRejection之收集


//真實計時器於模組載入時保存, 防懸置上限不受spyTimerMs影響
let realSetTimeout = setTimeout
let realClearTimeout = clearTimeout

//防懸置上限(毫秒): 只防事件永不來而整案懸置, 不是同步點; 正常時在此之前即落定
let MS_GUARD = 5000


//withTimeout, pm逾防懸置上限仍未落定者以Error reject
function withTimeout(pm, label) {
    let t = null
    let tm = new Promise((resolve, reject) => {
        t = realSetTimeout(() => reject(new Error(`懸置: ${label}`)), MS_GUARD)
    })
    return Promise.race([pm, tm]).finally(() => realClearTimeout(t))
}


//mkGate, 由測試決定何時落定之Promise
function mkGate() {
    let g = {}
    g.pm = new Promise((resolve, reject) => {
        g.resolve = resolve
        g.reject = reject
    })
    g.pm.catch(() => {}) //測試自己之Promise不列為未處理
    return g
}


//flush, 讓出到其後之巨任務, 使已排定之微任務與unhandledRejection之通知皆處理完(不是時間等待)
async function flush() {
    for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setImmediate(resolve))
    }
}


//watchUnhandled, 收集unhandledRejection(mocha不以之判失敗), 用畢須stop
function watchUnhandled() {
    let list = []
    let h = (e) => list.push(e)
    process.on('unhandledRejection', h)
    return { list, stop: () => process.off('unhandledRejection', h) }
}


//spyTimerMs, 執行fn期間記錄每次setTimeout之毫秒數(照常排定), 回傳毫秒數陣列; performance.now固定為0, 使以經過時間計算之剩餘毫秒為確定值
//fn收clock, clock.now可由測試推進
async function spyTimerMs(fn) {
    let ms = []
    let clock = { now: 0 }
    globalThis.setTimeout = (f, t, ...rest) => {
        ms.push(t)
        return realSetTimeout(f, t, ...rest)
    }
    performance.now = () => clock.now
    try {
        await fn(clock, ms)
    }
    finally {
        globalThis.setTimeout = realSetTimeout
        delete performance.now
    }
    return ms
}


//INT_CASES, 毫秒整數選項之輸入與採用值(null為取預設)
let INT_CASES = [
    [undefined, null], [null, null], [0, null], [-1, null], [1.5, null], [2147483648, null], [Infinity, null], ['abc', null], [{}, null], [true, null],
    [1, 1], ['5000', 5000], [2147483647, 2147483647],
]


export { withTimeout, mkGate, flush, watchUnhandled, spyTimerMs, INT_CASES }
