// 官方材料的核对日期与经验材料的收录日期分开记录。
export const catalogVersion = '2026-12-02';
export interface RuleSource {
  id: string;
  title: string;
  kind: string;
  scope: string;
  url?: string;
  checkedOn?: string;
  city?: string;
  validFrom?: string;
  validUntil?: string;
  locator?: string;
}
export const sources: Record<string, Omit<RuleSource, 'id'>> = {
  LAW: {
    title: '住房租赁条例', kind: '行政法规', scope: '城镇国有土地上的住房租赁，集体土地住房另核地方办法',
    checkedOn: catalogVersion, url: 'https://xzfg.moj.gov.cn/front/law/detail?LawID=1774',
  },
  CIVIL: {
    title: '中华人民共和国民法典', kind: '法律', scope: '中国大陆，按条文与实际约定核对',
    checkedOn: catalogVersion, url: 'https://www.samr.gov.cn/zw/zfxxgk/fdzdgknr/bgt/art/2023/art_60fb3863b7364b759123a42d1df568ca.html',
  },
  MODEL: {
    title: '城镇房屋租赁合同（2025 版）', kind: '官方示范合同', scope: '城镇居住房屋，供双方参照约定',
    checkedOn: catalogVersion, url: 'https://htsfwb.samr.gov.cn/View?id=2340996b-882d-47a4-b74d-c30784628737',
  },
  REPORT: {
    title: '2026 住房租赁消费避坑指南', kind: '投诉与问卷研究', scope: '该报告收集的投诉与租客问卷样本',
    url: 'https://tousu.sina.com.cn/articles/view/440961',
  },
  XHS_MEDIA: {
    title: '记者调查租房低价引流与额外收费', kind: '媒体调查', scope: '报道核实的房源及受访者',
    url: 'https://m.voc.com.cn/xhn/news/202606/32822370.html',
  },
  DOUBAN: {
    title: '豆瓣租客的看房到退房记录', kind: '个人经验', scope: '发帖人的租房经历',
    url: 'https://www.douban.com/group/topic/477570498/',
  },
  WEIBO: {
    title: '微博租客的租房经验分享', kind: '个人经验', scope: '分享者的租房经历',
    url: 'https://www.sina.cn/news/detail/5282933009023426.html',
  },
  REDNET: {
    title: '大学毕业生租房避坑指南', kind: '媒体实用指南', scope: '毕业生租房场景',
    url: 'https://fdc.rednet.cn/content/646040/69/16030687.html',
  },
  NEST: {
    title: 'NestHub 避坑指南', kind: '经验汇总', scope: '第三方整理的检查办法',
    url: 'https://nest-hub.eggcampus.com/docs/avoid-pitfalls',
  },
  PROSEC: {
    title: '假房东的 16 次“收割”', kind: '检察机关案例', scope: '宣恩县检察院公布的个案',
    url: 'https://xe.es.hbjc.gov.cn/ssjd_72664/202609/t20260921_1898562.shtml',
  },
  AIR: {
    title: '出租房空气质量纠纷案例', kind: '法治媒体案例', scope: '报道中的租赁纠纷与检测情况',
    url: 'https://legalinfo.moj.gov.cn/zhfxfzzx/fzzxyw/202407/t20240722_503171.html',
  },
  SZ: {
    title: '住房租赁资金监管通知续期', kind: '地方政策', scope: '深圳市住房租赁企业，适用主体和资金监管条件须核对原通知',
    city: '深圳', validFrom: '2025-06-11', validUntil: '2027-06-11', checkedOn: catalogVersion,
    url: 'https://www.sz.gov.cn/zfgb/2025/gb1374/content/post_12212325.html',
  },
  SYN: {title: '居间场景检查建议', kind: '产品整理', scope: '按本套房的实际情况判断'},
};
