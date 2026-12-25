//wrappedErrs.mjs: 包裝後之連線錯誤(sequelize之形態: 自身之訊息取自驅動之原錯誤而為空, 原錯誤在original、parent), 供recover與genTestData共用
//text為失敗訊息內應列之文字(憑證已遮罩), 所含之帳密為假值


let mkAgg = (msgs, code) => Object.assign(new AggregateError(msgs.map((v) => new Error(v)), ''), { code })


//不是Error之錯誤類別, 訊息由原型之存取器取自私有欄位: 遮罩物件時看不到
class DriverErr {
    #msg
    constructor(msg) {
        this.#msg = msg
    }

    get message() {
        return this.#msg
    }
}


let WRAPPED = [
    {
        name: 'parent為有errors兩項之AggregateError',
        mk: () => Object.assign(new Error(''), { parent: mkAgg(['connect ECONNREFUSED ::1:5432', 'connect ECONNREFUSED postgres://amy:s3cr9t-77@h1:5432/db'], 'ECONNREFUSED') }),
        text: 'connect ECONNREFUSED ::1:5432; connect ECONNREFUSED postgres://***@h1:5432/db',
    },
    {
        name: '只有parent.code',
        mk: () => Object.assign(new Error(''), { parent: Object.assign(new Error(''), { code: 'ECONNRESET' }) }),
        text: '<no message: object, code: ECONNRESET>',
    },
    {
        name: 'original之getter拋錯而parent有errors',
        mk: () => Object.defineProperty(Object.assign(new Error(''), { parent: mkAgg(['E-1', 'E-2'], 'ECONNREFUSED') }), 'original', {
            get: () => {
                throw new Error('E-getter')
            },
            enumerable: true,
        }),
        text: 'E-1; E-2',
    },
    {
        name: 'original沒有內容而parent有errors',
        mk: () => Object.assign(new Error(''), { original: {}, parent: mkAgg(['E-1', 'E-2'], 'ECONNREFUSED') }),
        text: 'E-1; E-2',
    },
    {
        name: 'original之訊息由類別之原型提供',
        mk: () => Object.assign(new Error(''), { original: new DriverErr('connect postgres://amy:s3cr9t-77@h1:5432/db'), parent: new Error('E-parent') }),
        text: 'connect postgres://***@h1:5432/db',
    },
]


export { WRAPPED, DriverErr }
