import type {
  BookFormat,
  CleaningRule,
  ContentCleaningConfig,
  TtsPronunciationRule,
} from '../types';

export const BUILTIN_AD_RULES: CleaningRule[] = [
  {
    id: 'builtin-ad-next-page',
    name: '网文翻页/未完提示',
    enabled: true,
    mode: 'regex',
    pattern: '^\\s*(?:本章未完|未完待续|请点击下一页|点击下一页继续阅读|欲知后事如何|小提示：按回车).*$',
    flags: 'gm',
    replacement: '',
    scope: 'global',
    builtin: true,
  },
  {
    id: 'builtin-ad-votes',
    name: '求票/收藏/打赏尾注',
    enabled: true,
    mode: 'regex',
    pattern: '^\\s*[（(【\\[]?\\s*(?:求月票|求推荐票|求订阅|求收藏|求打赏|求追读|感谢.*打赏|投.*月票|请大家收藏)[^\\n]{0,80}$',
    flags: 'gm',
    replacement: '',
    scope: 'global',
    builtin: true,
  },
  {
    id: 'builtin-ad-site-watermark',
    name: '盗版站点网址与访问水印',
    enabled: true,
    mode: 'regex',
    pattern: '^\\s*(?:手机用户请访问|最新章节请访问|记住本站网址|一秒记住|笔趣阁|顶点小说|飘天文学|起点中文网欢迎广大书友|本书首发来自|首发网址|最快更新)[^\\n]{0,120}$',
    flags: 'gm',
    replacement: '',
    scope: 'global',
    builtin: true,
  },
  {
    id: 'builtin-ad-url-line',
    name: '独立广告网址行',
    enabled: false,
    mode: 'regex',
    pattern: '^\\s*(?:https?:\\/\\/|www\\.)[a-z0-9.-]+\\.[a-z]{2,}(?:\\/[^\\s]*)?\\s*$',
    flags: 'gim',
    replacement: '',
    scope: 'global',
    builtin: true,
  },
  {
    id: 'builtin-ad-junk-divider',
    name: '超长乱码分隔符',
    enabled: false,
    mode: 'regex',
    pattern: '^\\s*([=*~#_—-]{8,}|[★☆◆◇■□●○]{5,})\\s*$',
    flags: 'gm',
    replacement: '',
    scope: 'global',
    builtin: true,
  },
];

export const DEFAULT_CLEANING_CONFIG: ContentCleaningConfig = {
  enabled: false,
  collapseBlankLines: true,
  scriptConversion: 'none',
  rules: BUILTIN_AD_RULES.map((r) => ({ ...r })),
};

// Rich common Traditional <-> Simplified character pairs for instant offline conversion
const TRAD_SIMP_PAIRS: ReadonlyArray<[string, string]> = [
  ['書閱讀畫體語言學時間開關門問問題實際國際電腦網絡軟體硬體系統資料檔案目錄頁面章節標題註釋筆記設定環境顯示隱藏搜尋尋尋找備份恢復同步載入下載上傳輸檔案夾選擇確認取消刪除編輯新增儲存保存記憶歷史記錄統計數據資訊內容結果過程狀態錯誤警告提示幫助說明版本更新啟動關閉連線服務器地址密碼憑證權限安全隱私鎖定解鎖語音朗讀播放暫停繼續停止速度音量緩存離線線上翻譯解釋總結分析對話助手模型視圖樣式主題背景顏色字體大小行距段距邊距縮進翻頁滾動橫屏豎屏雙頁單頁夜間護眼收藏分類標籤篩選排序導出導入分享複製粘貼高亮劃詞詞典生詞漫畫圖片縮放旋轉寬度高度自動手動預設自定義規則過濾廣告空行合併簡體繁體轉換萬與專為麼義樂亂爭產親僅從優會傳傷倫偽餘來俠偵側備億儀價兒黨兩冊寫軍農決況冷準涼減幾憑凱出擊劉則創劃劇劑劍力功務動勞勢勵勸勻匯區醫華協單賣衛卻廠歷厲壓厭參雙發變口古葉號司嘆籲吃合吊同後向嚇嗎君吝吞吟否吧含聽吳吸吹呂呈告員嗚周味呼命和詠咨咬咱咳咸咽哀品哄哇哈響啞嘩哥哦哨哭哲哺哼唄唇唐喚唬售唯唱唾商啟啡啤啥啦啪啼喀喂善喇喉喊喘喜喝喧喪喬喵噴喻嗅嗜嗟嗣嗡嗨嗪嘔嘖嘗嘛嘜嘯嘲嘴嘶撫撲敵數文斷無舊長見貝車馬魚鳥龍龜',
   '书阅读画体语言学时间开关门问问题实际国际电脑网络软件硬件系统资料档案目录页面章节标题注释笔记设定环境显示隐藏搜寻寻寻找备份恢复同步载入下载上传输档案夹选择确认取消删除编辑新增储存保存记忆历史记录统计数据资讯内容结果过程状态错误警告提示帮助说明版本更新启动关闭连线服务器地址密码凭证权限安全隐私锁定解锁语音朗读播放暂停继续停止速度音量缓存离线线上翻译解释总结分析对话助手模型视图样式主题背景颜色字体大小行距段距边距缩进翻页滚动横屏竖屏双页单页夜间护眼收藏分类标签筛选排序导出导入分享复制粘贴高亮划词词典生词漫画图片缩放旋转宽度高度自动手动预设自定义规则过滤广告空行合并简体繁体转换万与专为么义乐乱争产亲仅从优会传伤伦伪余来侠侦侧备亿仪价儿党两册写军农决况冷准凉减几凭凯出击刘则创划剧剂剑力功务动劳势励劝匀汇区医华协单卖卫却厂历厉压厌参双发变口古叶号司叹吁吃合吊同后向吓吗君吝吞吟否吧含听吴吸吹吕呈告员呜周味呼命和咏咨咬咱咳咸咽哀品哄哇哈响哑哗哥哦哨哭哲哺哼呗唇唐唤唬售唯唱唾商启啡啤啥啦啪啼喀喂善喇喉喊喘喜喝喧丧乔喵喷喻嗅嗜嗟嗣嗡嗨嗪呕啧尝嘛唛啸嘲嘴嘶抚扑敌数文断无旧长见贝车马鱼鸟龙龟'],
  ['愛礙安奧罷擺敗辦幫寶報飽畢閉變標表別賓濱補佈步財採彩參殘慘層產長償嘗場暢鈔超車徹沉塵稱撐成誠承程懲遲齒沖蟲寵抽籌醜處觸川穿傳瘡窗創純詞辭賜聰從叢粗促竄催錯達帶貸單擔膽彈當擋黨導島禱盜燈鄧敵滌遞點電墊澱調釣疊訂釘頂定東凍棟動鬥獨讀賭杜渡端斷鍛隊對頓奪鵝額惡餓兒爾發罰閥法繁反範飯訪紡飛廢費分紛墳奮粉豐風瘋馮縫鳳膚夫扶服福撫府輔復負婦附該改蓋概乾趕感幹剛鋼綱崗港高稿告擱歌閣革格個給根跟更耕工弓公功攻供宮恭貢溝狗夠構購姑孤估古谷股骨顧固刮掛乖關觀官冠館管貫慣光廣歸規龜閨軌鬼貴桂滾鍋國過還孩海害含寒韓喊漢汗旱航豪毫好耗號喝荷核合何河賀黑痕很恨恆橫衡轟紅宏洪鴻候厚後呼忽狐胡壺湖糊虎護互戶花華滑畫化話懷壞歡環還緩換喚患荒慌皇黃謊灰恢揮輝回毀悔匯會繪昏婚渾魂活火伙獲貨或惑擊機積飢跡激及吉級即極急疾集籍幾己擠計記紀忌技際劑繼既家加夾佳嘉價駕架假嫁監堅尖間艱兼肩檢撿簡減剪見件建健劍漸踐鑒鍵江將講獎降交郊焦膠澆驕嬌教較叫階皆接揭街節傑潔結解姐戒屆界借進近盡勁禁京經驚精井景警淨徑鏡競靜境糾究九酒舊救就居拘駒局菊橘舉矩句巨拒具俱劇據距聚卷捲決訣覺絕軍均君俊峻開凱刊堪勘看康慷抗考烤靠科顆殼咳可克刻客課肯懇坑空孔恐控口扣枯哭苦庫褲誇垮跨塊快寬款框礦虧窺歸葵愧潰昆困擴闊',
   '爱碍安奥罢摆败办帮宝报饱毕闭变标表别宾滨补布步财采彩参残惨层产长偿尝场畅钞超车彻沉尘称撑成诚承程惩迟齿冲虫宠抽筹丑处触川穿传疮窗创纯词辞赐聪从丛粗促窜催错达带贷单担胆弹当挡党导岛祷盗灯邓敌涤递点电垫淀调钓叠订钉顶定东冻栋动斗独读赌杜渡端断锻队对顿夺鹅额恶饿儿尔发罚阀法繁反范饭访纺飞废费分纷坟奋粉丰风疯冯缝凤肤夫扶服福抚府辅复负妇附该改盖概干赶感干刚钢纲岗港高稿告搁歌阁革格个给根跟更耕工弓公功攻供宫恭贡沟狗够构购姑孤估古谷股骨顾固刮挂乖关观官冠馆管贯惯光广归规龟闺轨鬼贵桂滚锅国过还孩海害含寒韩喊汉汗旱航豪毫好耗号喝荷核合何河贺黑痕很恨恒横衡轰红宏洪鸿候厚后呼忽狐胡壶湖糊虎护互户花华滑画化话怀坏欢环还缓换唤患荒慌皇黄谎灰恢挥辉回毁悔汇会绘昏婚浑魂活火伙获货或惑击机积饥迹激及吉级即极急疾集籍几己挤计记纪忌技际剂继既家加夹佳嘉价驾架假嫁监坚尖间艰兼肩检捡简减剪见件建健剑渐践鉴键江将讲奖降交郊焦胶浇骄娇教较叫阶皆接揭街节杰洁结解姐戒届界借进近尽劲禁京经惊精井景警净径镜竞静境纠究九酒旧救就居拘驹局菊橘举矩句巨拒具俱剧据距聚卷卷决诀觉绝军均君俊峻开凯刊堪勘看康慷抗考烤靠科颗壳咳可克刻客课肯恳坑空孔恐控口扣枯哭苦库裤夸垮跨块快宽款框矿亏窥归葵愧溃昆困扩阔'],
  ['來賴藍籃欄攔蘭覽懶爛狼廊朗浪撈勞牢老佬樂雷累壘類冷離梨黎禮李里理鯉力歷厲立麗利勵例連聯廉憐蓮臉練煉戀良涼梁糧兩輛亮諒量聊療遼了料列烈裂獵鄰林臨淋靈鈴陵齡領嶺令另流留劉柳六龍籠聾隆壟樓漏露盧爐蘆魯陸錄鹿路賂驢旅屢履律慮率綠亂掠略輪倫論羅蘿邏鑼螺裸落絡媽麻馬碼瑪螞罵嗎買賣邁麥脈滿漫慢忙盲茫貓毛矛茅茂冒貿帽貌麼沒枚眉梅媒煤每美妹門悶們萌盟猛夢迷謎米秘蜜眠綿棉免勉面苗描秒廟妙滅民敏名明鳴命摸模膜磨魔抹末莫墨默謀某母木目牧墓幕慕拿哪內南難囊惱腦鬧呢嫩能泥尼擬逆年念娘釀鳥尿捏您寧凝牛扭紐農濃弄奴努怒暖挪諾哦歐偶爬怕拍排牌派攀盤判叛盼龐旁胖拋跑泡炮陪賠培佩配噴盆朋棚蓬膨捧碰批披劈皮疲脾匹屁篇偏片騙飄漂票拼貧頻品聘平評憑屏瓶萍坡潑頗婆迫破剖撲鋪葡蒲樸普譜七妻棲戚期欺漆齊其奇騎棋旗企啟起氣棄汽泣契器恰洽千遷簽謙鉛錢前潛淺遣欠歉槍腔強牆搶悄敲橋喬僑巧切茄且竊親侵欽芹琴禽勤青輕傾清情晴頃請慶窮秋丘邱球求區驅屈趨曲渠取去趣圈權全泉拳犬勸券缺卻雀確鵲群燃染讓饒擾繞惹熱人仁忍認任仍日榮融容絨柔肉如儒乳辱入軟銳瑞潤若弱撒灑薩塞賽三傘散桑喪掃嫂色森僧殺沙紗傻啥篩曬山刪杉衫閃陝善扇傷商賞上尚燒稍梢少哨紹奢蛇舌捨舍設社射涉攝申伸身深紳神審嬸腎慎滲升生聲牲勝繩省聖盛剩屍失師詩施獅濕十什石時識實拾蝕食史使始駛士氏世市示式事侍勢視試飾室適逝釋收手守首壽受獸售授瘦書殊舒叔疏輸蔬熟暑署鼠薯屬術束述樹豎數刷耍衰摔甩帥雙霜爽誰水稅睡順說碩絲司私思斯撕死四寺似飼肆松聳宋送頌搜艘蘇俗訴肅素速宿塑酸蒜算雖隨歲碎穗孫損筍縮所鎖他她它塌塔踏台抬太態泰貪攤灘壇談痰坦毯嘆炭探湯唐堂塘糖躺趟濤掏逃桃陶淘討套特疼騰藤梯踢提題蹄體替天添田甜填挑條跳貼鐵廳聽亭庭停挺艇通同桐銅童統桶痛偷頭投透突圖徒塗途屠土吐兔團推頹腿退吞屯拖托脫駝妥拓挖蛙娃瓦襪歪外彎灣玩頑丸完碗挽晚萬汪亡王網往忘旺望危威微為圍違唯維偉偽尾緯委萎衛未位味畏胃喂魏慰溫文聞紋穩問翁窩我臥握烏污屋無吳吾五午伍武舞務物誤霧西吸希析息昔稀溪錫犧習席襲洗喜戲細蝦瞎峽狹下夏嚇仙先纖掀鮮閒賢弦咸嫌銜顯險現縣獻憲陷限線相香鄉箱翔詳祥想響享項巷像向象橡蕭銷消宵小曉孝校笑效歇協邪脅斜諧鞋寫泄瀉卸謝屑薪心辛欣新信興星腥刑行形型醒姓幸性凶兄胸雄熊休修羞朽秀繡袖鏽虛需許序敘畜緒續宣懸旋選學雪血尋巡詢循訓訊迅壓呀押鴉鴨牙芽崖啞雅亞咽煙淹延嚴言岩沿炎研鹽顏掩眼演厭宴艷驗燕央秧揚羊陽楊洋仰養氧樣腰邀搖遙窯謠咬藥要耀爺也冶野業葉頁夜液一依衣醫儀遺疑宜姨移已以椅蟻義億憶藝議亦異役譯易疫益誼意毅翼因陰音姻銀引飲隱印英鷹迎盈營螢影映硬擁庸永詠泳勇湧用優憂幽悠尤由郵猶油游友有右又幼誘于予余魚娛漁愉愚與宇羽雨語玉郁育獄浴預域欲喻寓御裕遇愈譽冤元員園原圓援源緣遠院願約月悅閱越雲勻允運蘊韻雜災栽宰載再在咱暫贊臟葬遭糟鑿早棗澡燥躁責擇則澤賊怎增贈扎渣札軋閘眨詐摘宅窄債寨沾粘展佔戰站張章漲掌丈仗帳脹障招昭找沼召兆趙照罩遮折哲者這浙針偵珍真診枕陣振鎮震爭征掙睜蒸整正證政鄭症之支汁芝枝知織脂肢職直植殖值執址紙指止只旨志至制治質致智置中忠終鐘衷腫種仲眾重州舟周洲粥軸肘晝皺朱株珠諸豬竹燭逐主煮囑住助注駐柱祝著築抓爪專磚轉賺裝莊妝撞狀追錐墜綴准桌捉卓著濁酌資姿滋紫仔子自字宗綜棕蹤總縱走奏租足族阻組祖鑽嘴最罪醉尊遵昨左作坐座做',
   '来赖蓝篮栏拦兰览懒烂狼廊朗浪捞劳牢老佬乐雷累垒类冷离梨黎礼李里理鲤力历厉立丽利励例连联廉怜莲脸练炼恋良凉梁粮两辆亮谅量聊疗辽了料列烈裂猎邻林临淋灵铃陵龄领岭令另流留刘柳六龙笼聋隆垄楼漏露卢炉芦鲁陆录鹿路赂驴旅屡履律虑率绿乱掠略轮伦论罗萝逻锣螺裸落络妈麻马码玛蚂骂吗买卖迈麦脉满漫慢忙盲茫猫毛矛茅茂冒贸帽貌么没枚眉梅媒煤每美妹门闷们萌盟猛梦迷谜米秘蜜眠绵棉免勉面苗描秒庙妙灭民敏名明鸣命摸模膜磨魔抹末莫墨默谋某母木目牧墓幕慕拿哪内南难囊恼脑闹呢嫩能泥尼拟逆年念娘酿鸟尿捏您宁凝牛扭纽农浓弄奴努怒暖挪诺哦欧偶爬怕拍排牌派攀盘判叛盼庞旁胖抛跑泡炮陪赔培佩配喷盆朋棚蓬膨捧碰批披劈皮疲脾匹屁篇偏片骗飘漂票拼贫频品聘平评凭屏瓶萍坡泼颇婆迫破剖扑铺葡蒲朴普谱七妻栖戚期欺漆齐其奇骑棋旗企启起气弃汽泣契器恰洽千迁签谦铅钱前潜浅遣欠歉枪腔强墙抢悄敲桥乔侨巧切茄且窃亲侵钦芹琴禽勤青轻倾清情晴顷请庆穷秋丘邱球求区驱屈趋曲渠取去趣圈权全泉拳犬劝券缺却雀确鹊群燃染让饶扰绕惹热人仁忍认任仍日荣融容绒柔肉如儒乳辱入软锐瑞润若弱撒洒萨塞赛三伞散桑丧扫嫂色森僧杀沙纱傻啥筛晒山删杉衫闪陕善扇伤商赏上尚烧稍梢少哨绍奢蛇舌舍舍设社射涉摄申伸身深绅神审婶肾慎渗升生声牲胜绳省圣盛剩尸失师诗施狮湿十什石时识实拾蚀食史使始驶士氏世市示式事侍势视试饰室适逝释收手守首寿受兽售授瘦书殊舒叔疏输蔬熟暑署鼠薯属术束述树竖数刷耍衰摔甩帅双霜爽谁水税睡顺说硕丝司私思斯撕死四寺似饲肆松耸宋送颂搜艘苏俗诉肃素速宿塑酸蒜算虽随岁碎穗孙损笋缩所锁他她它塌塔踏台抬太态泰贪摊滩坛谈痰坦毯叹炭探汤唐堂塘糖躺趟涛掏逃桃陶淘讨套特疼腾藤梯踢提题蹄体替天添田甜填挑条跳贴铁厅听亭庭停挺艇通同桐铜童统桶痛偷头投透突图徒涂途屠土吐兔团推颓腿退吞屯拖托脱驼妥拓挖蛙娃瓦袜歪外弯湾玩顽丸完碗挽晚万汪亡王网往忘旺望危威微为围违唯维伟伪尾纬委萎卫未位味畏胃喂魏慰温文闻纹稳问翁窝我卧握乌污屋无吴吾五午伍武舞务物误雾西吸希析息昔稀溪锡牺习席袭洗喜戏细虾瞎峡狭下夏吓仙先纤掀鲜闲贤弦咸嫌衔显险现县献宪陷限线相香乡箱翔详祥想响享项巷像向象橡萧销消宵小晓孝校笑效歇协邪胁斜谐鞋写泄泻卸谢屑薪心辛欣新信兴星腥刑行形型醒姓幸性凶兄胸雄熊休修羞朽秀绣袖锈虚需许序叙畜绪续宣悬旋选学雪血寻巡询循训讯迅压呀押鸦鸭牙芽崖哑雅亚咽烟淹延严言岩沿炎研盐颜掩眼演厌宴艳验燕央秧扬羊阳杨洋仰养氧样腰邀摇遥窑谣咬药要耀爷也冶野业叶页夜液一依衣医仪遗疑宜姨移已以椅蚁义亿忆艺议亦异役译易疫益谊意毅翼因阴音姻银引饮隐印英鹰迎盈营萤影映硬拥庸永咏泳勇涌用优忧幽悠尤由邮犹油游友有右又幼诱于予余鱼娱渔愉愚与宇羽雨语玉郁育狱浴预域欲喻寓御裕遇愈誉冤元员园原圆援源缘远院愿约月悦阅越云匀允运蕴韵杂灾栽宰载再在咱暂赞脏葬遭糟凿早枣澡燥躁责择则泽贼怎增赠扎渣札轧闸眨诈摘宅窄债寨沾粘展占战站张章涨掌丈仗帐胀障招昭找沼召兆赵照罩遮折哲者这浙针侦珍真诊枕阵振镇震争征挣睁蒸整正证政郑症之支汁芝枝知织脂肢职直植殖值执址纸指止只旨志至制治质致智置中忠终钟衷肿种仲众重州舟周洲粥轴肘昼皱朱株珠诸猪竹烛逐主煮嘱住助注驻柱祝著筑抓爪专砖转赚装庄妆撞状追锥坠缀准桌捉卓著浊酌资姿滋紫仔子自字宗综棕踪总纵走奏租足族阻组祖钻嘴最罪醉尊遵昨左作坐座做'],
];

let t2sMap: Map<string, string> | null = null;
let s2tMap: Map<string, string> | null = null;

function ensureScriptMaps() {
  if (t2sMap && s2tMap) return;
  t2sMap = new Map();
  s2tMap = new Map();
  for (const [trad, simp] of TRAD_SIMP_PAIRS) {
    const len = Math.min(trad.length, simp.length);
    for (let i = 0; i < len; i++) {
      const t = trad[i];
      const s = simp[i];
      if (t !== s) {
        if (!t2sMap.has(t)) t2sMap.set(t, s);
        if (!s2tMap.has(s)) s2tMap.set(s, t);
      }
    }
  }
}

export function convertChineseScript(text: string, mode: 'none' | 't2s' | 's2t'): string {
  if (mode === 'none' || !text) return text;
  ensureScriptMaps();
  const map = mode === 't2s' ? t2sMap! : s2tMap!;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    out += map.get(ch) ?? ch;
  }
  return out;
}

export function convertChineseScriptInHtml(html: string, mode: 'none' | 't2s' | 's2t'): string {
  if (mode === 'none' || !html) return html;
  return html.replace(/(<[^>]+>)|([^<]+)/g, (_, tag, text) =>
    tag ? tag : convertChineseScript(text, mode)
  );
}

/**
 * Collapse 3 or more consecutive blank lines into exactly 2 blank lines.
 * A "blank line" is a line containing only whitespace (spaces, tabs, NBSP, ideographic space).
 * Example:
 *   "A\n\n\n\nB" (3 blank lines between A and B) -> "A\n\n\nB" (2 blank lines between A and B)
 *   "A\n\n\nB"   (2 blank lines) -> unchanged
 *   "A\n\nB"     (1 blank line)  -> unchanged
 */
export function collapseExcessBlankLinesText(
  input: string,
  opts?: { protectMarkdown?: boolean }
): string {
  const normalized = String(input || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const out: string[] = [];
  let consecutiveBlank = 0;
  let inFence = false;
  let inMath = false;

  for (const line of lines) {
    if (opts?.protectMarkdown) {
      if (/^\s*(`{3,}|~{3,})/.test(line)) {
        inFence = !inFence;
        consecutiveBlank = 0;
        out.push(line);
        continue;
      }
      if (!inFence && /^\s*\$\$\s*$/.test(line)) {
        inMath = !inMath;
        consecutiveBlank = 0;
        out.push(line);
        continue;
      }
      if (inFence || inMath) {
        out.push(line);
        continue;
      }
    }

    const isBlank = /^[ \t\u00a0\u3000]*$/.test(line);
    if (isBlank) {
      consecutiveBlank++;
      if (consecutiveBlank <= 2) {
        out.push('');
      }
    } else {
      consecutiveBlank = 0;
      out.push(line);
    }
  }
  return out.join('\n');
}

/**
 * Collapse 3 or more consecutive empty HTML paragraphs/breaks into 2.
 */
export function collapseExcessBlankLinesHtml(html: string): string {
  if (!html) return html;
  // 1) Collapse 3+ consecutive <br> tags into 2
  let out = html.replace(/(?:<br\s*\/?>\s*){3,}/gi, '<br><br>');
  // 2) Collapse 3+ consecutive empty <p>/<div> blocks into 2
  const emptyBlock = '(?:<(?:p|div)(?:\\s[^>]*)?>\\s*(?:&nbsp;|&#160;|\\u00a0|<br\\s*\\/?>|\\s)*<\\/(?:p|div)>\\s*)';
  const re = new RegExp(`(${emptyBlock}){3,}`, 'gi');
  out = out.replace(re, '<p class="blank-line" aria-hidden="true"></p><p class="blank-line" aria-hidden="true"></p>');
  return out;
}

const MAX_PATTERN_LEN = 500;
const MAX_RULE_COUNT = 1000;

export function compileRuleRegex(rule: CleaningRule): RegExp | null {
  if (!rule.pattern || rule.pattern.length > MAX_PATTERN_LEN) return null;
  try {
    if (rule.mode === 'text') {
      const escaped = rule.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(escaped, 'g');
    }
    const rawFlags = (rule.flags || 'gm').replace(/[^gimsu]/g, '');
    const flags = rawFlags.includes('g') ? rawFlags : `${rawFlags}g`;
    return new RegExp(rule.pattern, flags);
  } catch {
    return null;
  }
}

export function getActiveCleaningRules(
  config: ContentCleaningConfig,
  opts?: { bookId?: string; bookTitle?: string; format?: BookFormat }
): CleaningRule[] {
  if (!config?.enabled || !Array.isArray(config.rules)) return [];
  const disabledSubs = new Set(
    (config.subscriptions || []).filter((s) => !s.enabled).map((s) => s.id)
  );
  const title = (opts?.bookTitle || '').trim();
  return config.rules.slice(0, MAX_RULE_COUNT).filter((r) => {
    if (!r.enabled || !r.pattern) return false;
    if (r.subscriptionId && disabledSubs.has(r.subscriptionId)) return false;
    if (r.scope === 'book' && opts?.bookId && r.bookId && r.bookId !== opts.bookId) return false;
    if (r.scope === 'book' && !opts?.bookId) return false;
    if (r.bookScope && title) {
      const scopes = r.bookScope.split(/[,，|]/).map((s) => s.trim()).filter(Boolean);
      if (scopes.length > 0 && !scopes.some((s) => title.includes(s))) return false;
    }
    if (r.excludeScope && title) {
      const excludes = r.excludeScope.split(/[,，|]/).map((s) => s.trim()).filter(Boolean);
      if (excludes.some((s) => title.includes(s))) return false;
    }
    if (r.formats && r.formats.length > 0 && opts?.format && !r.formats.includes(opts.format)) {
      return false;
    }
    return true;
  });
}

export function applyCleaningToText(
  text: string,
  config: ContentCleaningConfig | undefined,
  opts?: { bookId?: string; format?: BookFormat; protectMarkdown?: boolean }
): { text: string; hitCount: number; hitsByRule: Record<string, number> } {
  if (!config || !text) {
    return { text: text || '', hitCount: 0, hitsByRule: {} };
  }
  let out = text.replace(/\r\n?/g, '\n');
  let hitCount = 0;
  const hitsByRule: Record<string, number> = {};

  if (config.enabled) {
    const activeRules = getActiveCleaningRules(config, opts);
    for (const rule of activeRules) {
      const re = compileRuleRegex(rule);
      if (!re) continue;
      let count = 0;
      out = out.replace(re, (...args) => {
        count++;
        return rule.replacement ?? '';
      });
      if (count > 0) {
        hitsByRule[rule.id] = count;
        hitCount += count;
      }
    }
  }

  if (config.collapseBlankLines) {
    out = collapseExcessBlankLinesText(out, { protectMarkdown: opts?.protectMarkdown });
  }

  if (config.scriptConversion && config.scriptConversion !== 'none') {
    out = convertChineseScript(out, config.scriptConversion);
  }

  return { text: out, hitCount, hitsByRule };
}

export function applyCleaningToHtml(
  html: string,
  config: ContentCleaningConfig | undefined,
  opts?: { bookId?: string; format?: BookFormat }
): { html: string; hitCount: number } {
  if (!config || !html) return { html: html || '', hitCount: 0 };
  let out = html;
  let hitCount = 0;

  if (typeof DOMParser !== 'undefined' && (config.enabled || config.scriptConversion !== 'none')) {
    const doc = new DOMParser().parseFromString(`<div id="__xlp_clean_root__">${out}</div>`, 'text/html');
    const root = doc.getElementById('__xlp_clean_root__');
    if (root) {
      const activeRules = config.enabled ? getActiveCleaningRules(config, opts) : [];
      const compiled = activeRules
        .map((r) => ({ rule: r, re: compileRuleRegex(r) }))
        .filter((x): x is { rule: CleaningRule; re: RegExp } => x.re !== null);

      const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const textNodes: Text[] = [];
      let node = walker.nextNode();
      while (node) {
        const parentTag = node.parentElement?.tagName?.toLowerCase();
        if (parentTag !== 'code' && parentTag !== 'pre' && parentTag !== 'script' && parentTag !== 'style') {
          textNodes.push(node as Text);
        }
        node = walker.nextNode();
      }

      for (const tn of textNodes) {
        let val = tn.nodeValue || '';
        for (const { rule, re } of compiled) {
          re.lastIndex = 0;
          val = val.replace(re, () => {
            hitCount++;
            return rule.replacement ?? '';
          });
        }
        if (config.scriptConversion && config.scriptConversion !== 'none') {
          val = convertChineseScript(val, config.scriptConversion);
        }
        tn.nodeValue = val;
      }
      out = root.innerHTML;
    }
  } else if (config.enabled || config.scriptConversion !== 'none') {
    // Fallback for non-DOM environments
    const res = applyCleaningToText(out, { ...config, collapseBlankLines: false }, opts);
    out = res.text;
    hitCount = res.hitCount;
  }

  if (config.collapseBlankLines) {
    out = collapseExcessBlankLinesHtml(out);
  }

  return { html: out, hitCount };
}

/**
 * Apply TTS-only pronunciation substitutions (e.g. polyphonic characters, proper nouns)
 * without altering displayed text.
 */
export function applyTtsPronunciationRules(
  text: string,
  rules: TtsPronunciationRule[] | undefined
): string {
  if (!text || !Array.isArray(rules) || rules.length === 0) return text;
  let out = text;
  for (const r of rules) {
    if (!r.enabled || !r.pattern || r.pattern.length > MAX_PATTERN_LEN) continue;
    try {
      const re = r.isRegex
        ? new RegExp(r.pattern, 'g')
        : new RegExp(r.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      out = out.replace(re, r.replacement ?? '');
    } catch {
      // skip invalid rule
    }
  }
  return out;
}
