// 两套房分别建档。第二套的相反说法用来检查返回第一套时的归属。
export const scenarios = [
  {
    id: 'repair', house: '青禾里 402', other: '松月里 603', topic: '家电与维修',
    note: '房东说空调自然损坏由他付维修费。', otherNote: '空调维修费由租客付。',
    excerpt: '空调等设备发生故障，维修费用由双方协商。',
    comparison: '表述有差异', question: '空调自然损坏时，能把由房东承担维修费写进合同吗？',
  },
  {
    id: 'deposit', house: '桂花里 302', other: '桂花里 320', topic: '租金与额外费用',
    note: '房东说交接后三天退押金。', otherNote: '房东说交接后三十天退押金。',
    shortcut: true, excerpt: '房屋交接完成后，出租人退还押金。',
    comparison: '表述有差异', question: '302 的三天从交接哪一天开始算，能写明退款期限吗？',
  },
  {
    id: 'observation', house: '新桥巷 201', other: '南苑 502', topic: '用水与渗漏',
    note: '房东答应交钥匙前换掉漏水的龙头。', otherNote: '厨房龙头由租客自己更换。',
    decision: '安排复看', observation: true, comparison: '表述有差异', excerpt: '出租人按房屋现状交付。',
    question: '能在交接清单上写明交钥匙前换好龙头吗？',
  },
  {
    id: 'offline', house: '栖桐里 701', other: '云杉里 501', topic: '租金与额外费用',
    note: '房东说月租包含物业费。', otherNote: '物业费每季度另收。',
    shortcut: true, offline: true, excerpt: '每月租金三千元，于每月五日前支付。',
    comparison: '当前材料未找到', question: '这段只写了租金，物业费包含在月租里写在哪一条？',
  },
  {
    id: 'restore', house: '溪南里 102', other: '竹园 401', topic: '家电与维修',
    note: '入住前由房东安装热水器。', otherNote: '热水器由租客自行购买。',
    decision: '放弃此房', excerpt: '出租人负责在交付前安装热水器。',
    comparison: '文字相符', question: '交房当天能一起试开热水器并记入交接单吗？',
  },
];
