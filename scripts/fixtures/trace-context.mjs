// Synthetic transcripts exercise different decision boundaries. The caller
// passes the records through the real host before rendering or inspecting.
export function traceContextCases(tr) {
  function full(current,text,decision='continue',opts={}) {
    return {state:'open',need:'latest',scope:'text',decision,current,text,confidence:0.91,...opts}
  }
  function ranked(current,first,alt) {
    return {state:'open',need:'latest',scope:'text',current,first,...(alt && {alt})}
  }
  const year=yr=>tr('按 '+yr+' 年的销量画一张季度折线图。','Chart quarterly sales for '+yr+'.')
  return {
    sources:{
      lines:[tr('比较两种缓存策略，最后再补一份监控指标清单。','Compare the two cache policies and list monitoring metrics at the end.'),
        tr('甲方案按时间失效，乙方案主动刷新。','A expires on time. B actively refreshes.'),
        tr('我的习惯是用表格对比，先列风险。','I prefer tables. Show risks first.'),
        tr('甲可能返回旧值，乙可能重复刷新。','A may return stale data. B may refresh twice.'),
        tr('现在只看乙方案，实际表现怎么样？','Focus on B for now. How does it perform?'),
        tr('乙方案在同时写入时重复刷新，缓存命中率下降 12%。','B refreshes twice under concurrent writes. The cache hit rate drops by 12%.')],
      memory:[{intent:'verify-result'},{intent:'compare-options'},{intent:'verify-result'}],
      frames:[full(tr('缓存命中率下降 12%','cache hit rate drops by 12%'),tr('请补充乙方案的监控指标清单。','List the monitoring metrics for B.'),'continue',
        {need:'U1',prior:[tr('监控指标清单','monitoring metrics')]}),
        full(tr('同时写入时重复刷新','refreshes twice under concurrent writes'),tr('怎样验证同时写入是否会导致重复刷新？','How do I check for duplicate refreshes under concurrent writes?'),'verify')],
      expected:2,
    },
    revision:{
      lines:[year(2024),tr('已画出 2024 年的季度走势。','Here is the 2024 chart.'),year(2025),
        tr('2025 年第三季度销量最高，比第二季度多 38 台。','Sales peaked in Q3 2025, up 38 units from Q2.')],
      frames:[full(tr('比第二季度多 38 台','up 38 units from Q2'),tr('在图上标出第三季度多出的 38 台。','Label the 38-unit increase on the chart.'),'refine')],
      expected:1,
    },
    resume:{
      lines:[tr('先列迁移风险，然后给出回滚清单。','List migration risks, then write a rollback checklist.'),
        tr('两个风险是缓存不一致和写入中断。','Risks include stale caches and interrupted writes.'),
        tr('插问一下，缓存多久过期？','Quick question, when does the cache expire?'),
        tr('缓存的有效期是 10 分钟。','The cache expires after 10 minutes.')],
      frames:[ranked(tr('有效期是 10 分钟','expires after 10 minutes'),
        ['continue',0.92,tr('按 10 分钟的缓存有效期列出检查清单。','List the checks for a ten-minute cache lifetime.')])],
      auto:true,route:'resume',expected:1,
    },
    scoped:{
      lines:[tr('把安装说明拆成三步。','Split the setup instructions into three steps.'),
        tr('第一步是设置工作目录。','Step one sets the working directory.'),
        tr('只改这一步，别往下讲，给新手看。','Stay on this step and make it clearer for beginners.'),
        tr('先在桌面建一个空文件夹。','Create an empty folder on your desktop.')],
      frames:[ranked(tr('空文件夹','empty folder'),
        ['refine',0.94,tr('这一步能再加一个文件夹命名的例子吗？','Add an example folder name to this step.')],
        ['continue',0.78,tr('进入第二步。','Go to step two.')])],
      auto:true,route:'stay',expected:1,
    },
    evidence:{
      lines:[tr('比较两套方案的成本和交付周期。','Compare cost and delivery time for both plans.'),
        tr('先明确按月还是按年核算。','Should I use monthly or annual costs?'),
        tr('用年费，统一按美元。','Use annual costs in dollars.'),
        tr('甲方案年费 800 美元，乙方案年费 600 美元。','A costs $800 a year and B costs $600 a year.')],
      frames:[full(tr('甲方案年费 800 美元','A costs $800 a year'),tr('再补上两套方案的交付周期。','Please add the delivery time for both plans.'),'continue',
        {need:'U1',prior:[tr('交付周期','delivery time')]}),
        full(tr('乙方案年费 600 美元','B costs $600 a year'),tr('乙方案的 600 美元包含哪些费用？','What does the $600 for B cover?'),'verify')],
      expected:2,
    },
    failed:{
      lines:[tr('只读排查购物车测试，先不要提交。','Investigate the cart tests in read-only mode. Do not commit.'),
        tr('构建成功。登录和商品页通过。结算页加载正常。把购物车清空再恢复，折扣会叠加两次。失败点集中在重复恢复优惠券。','The build and checkout passed. After the cart empties and restores, discounts stack twice. Failures point to duplicate coupon restores.')],
      state:{testsRan:true,testsPassed:false,testFailures:2,buildRan:true,buildFailed:false,toolResults:5},
      frames:[full(tr('重复恢复优惠券','duplicate coupon restores'),tr('怎么验证优惠券只恢复了一次？','How can I verify that each coupon is restored only once?'),'verify')],
      expected:1,
    },
    task:{
      lines:[],
      state:{goal:{objective:tr('完成发布前检查','Finish the release review'),phase:'active'},planActive:true,
        todos:[{content:tr('核对变更记录','Check the changelog'),status:'pending'},
          {content:tr('构建安装包','Build the package'),status:'completed'}]},
      frames:[full(tr('核对变更记录','Check the changelog'),tr('列出变更记录中遗漏的修复。','List any fixes missing from the changelog.'),'continue',{need:'T2'})],
      expected:1,
    },
    mismatch:{
      lines:[tr('把时间改到周三，地点不变。','Move the meeting to Wednesday. Keep the venue.'),
        tr('确认，会议仍定在周二下午。','Confirmed for Tuesday afternoon.')],
      frames:[full(tr('仍定在周二下午','Tuesday afternoon'),tr('请把周二更正为周三。','Please correct Tuesday to Wednesday.'),'correct',{state:'conflict'})],
      expected:1,
    },
    missing:{
      lines:[tr('给出接口签名和返回示例。','Show the API signature and a sample response.'),
        tr('接口签名为 listOrders(page, size)。','The signature is listOrders(page, size).')],
      frames:[full('listOrders(page, size)',tr('再给一个分页返回示例。','Add an example paginated response.'),'continue',{state:'partial'})],
      expected:1,
    },
    paragraphs:{
      lines:[tr('先定位超时原因，再给出可验证的修复建议。','Isolate the timeout, then propose a fix we can test.'),
        tr('串行和并行两组测试正在核对。','I am comparing serial and concurrent tests.'),
        tr('只看并发失败的用例，先别改代码。','Focus on failed concurrent cases. Leave the code unchanged.'),
        tr('串行基准已经通过，重复运行三次均正常。\n\n并发场景下，复用连接时触发了超时。\n\n\n结论：只剩并发请求超时。','All serial runs passed three times.\n\nThe shared pool times out under load.\n\n\nSummary: Only concurrent requests time out.')],
      frames:[full(tr('只剩并发请求超时','Only concurrent requests time out'),
        tr('列出不改代码就能缩小范围的排查步骤。','List diagnostic steps that do not change the code.'),'continue',
        {confidence:0.72,alternatives:[
          ['verify',0.50,tr('怎么核对连接池的等待时间？','How can I measure the pool wait time?')],
          ['apply',0.45,tr('把同一思路用在批量请求上。','Apply this approach to batched requests.')],
        ]})],
      expected:1,
    },
  }
}
