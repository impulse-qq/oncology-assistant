// Optional search hints. They describe related vocabulary, not medical equivalence.
// Aliases are literal strings. Only the English words on the right enter ranking.
const groups: [string, string][] = [
	["筛查|筛检|普查|早筛", "screening"],
	["筛选|筛入", "screened eligible eligibility"],
	["收益|获益|好处|有益|benefits", "benefits benefit"],
	[
		"寿命|多活|活得更久|延长生命|life expectancy",
		"life expectancy years survival",
	],
	["生活得好|活得好|生活品质|生活水平|生活状况", "quality life HRQOL"],
	["重新入院|再入院", "readmission rehospitalization"],
	["住院|入院", "hospitalization hospitalized hospital inpatient admission"],
	["风险|危险性", "risk hazard"],
	["合并症|共病", "comorbidity comorbidities"],
	["合并用药|同时用药", "concomitant medication"],
	[
		"多少名|几个人|几位|人数|多少人|多少例",
		"participants patients enrolled sample",
	],
	[
		"参加者|参与者|受试者|参加的人|参与的人|enrollees",
		"participants patients subjects",
	],
	[
		"招募|招人|招收|recruit|recruited|recruitment",
		"recruitment recruited sampling participants",
	],
	["抽样|取样|抽取样本|sampling", "sampling sample"],
	["连续纳入|连续入组", "consecutive"],
	["单中心|一家医院|一个中心|同一医院", "single-center single-centre"],
	["多个中心|多家医院|多中心", "multicenter multicentre"],
	[
		"分组|分配|分到|哪一组|assigned|allocation",
		"randomized assignment allocation randomization",
	],
	[
		"等候|等待组|等待名单|waiting list|wait list|waitlist",
		"waitlist-controlled waitlist waiting",
	],
	["试点|先导|预试验|可行性|探索性", "pilot feasibility"],
	["观察研究|观察性|非干预", "observational"],
	[
		"随访|追踪|跟踪|回访|followup|follow up|follow-up",
		"follow-up followup longitudinal time",
	],
	[
		"失访|退出研究|退出试验|中途退出|dropout",
		"attrition dropout withdrawals lost",
	],
	[
		"完成研究|完成试验|完成随访|finished|completers",
		"completed completion completers participants",
	],
	[
		"评估|测量|测几|测一次|测了|几次|几回|assessment|how often",
		"assessments assessment assessed measures time intervals",
	],
	[
		"间隔|每隔|多久|频率|how often|frequency",
		"intervals duration frequency months",
	],
	["计时|用时|耗时", "duration time timed timer"],
	["每月|按月|每个月|半年|每年|year-long", "months years"],
	["每周|每星期", "weeks weekly"],
	[
		"起作用|效果|有效果|有没有用|有用吗|影响|changed",
		"effects effect impact change",
	],
	["改善|好转|变好|提升|improvement", "improved improvement improvements"],
	[
		"降低|减轻|下降|减少|变少|decrease|decreased",
		"decreased reduction lower reduced",
	],
	[
		"联系|关系|关联|相关|相关性|link|linked|relationship|association|related",
		"associated association associations correlations correlated",
	],
	[
		"差异|差别|区别|明显不同|不一样|differ|differed|difference|differences",
		"differences difference different",
	],
	[
		"有明显|明显差|不显著|不明显|clear|clearly|nonsignificant",
		"statistically significant",
	],
	[
		"整体|合并样本|汇总|综合分析|combined|pooled",
		"combined pooled overall meta-analysis",
	],
	["矛盾|不相符|分歧|不一致", "inconsistent differences heterogeneity"],
	["不确定|可信范围", "uncertainty confidence interval"],
	["误差|偏差|偏倚|偏误", "bias biased"],
	["随机", "randomised randomized randomization"],
	[
		"完整性|数据缺失|资料缺失|资料缺漏|资料不全|数据不全|缺失数据|缺漏|missing data",
		"missing data excluded completeness",
	],
	["定性|质性|访谈|interviewing", "qualitative interview interviews"],
	["双语|多语种", "bilingual"],
	["社区|基层", "community community-based"],
	["社交媒体|社交网络", "social media"],
	["大学|高校", "university"],
	[
		"网络|线上|在线|远程|digital health|online",
		"online digital eHealth web-based internet",
	],
	["传单|宣传单|宣传材料|海报", "flyer flyers posters"],
	["心理|精神状况", "psychological mental"],
	["身体|躯体", "physical"],
	["认知|思维|记忆力", "cognitive cognition"],
	[
		"活动能力|功能|abilities|functioning|capabilities",
		"function functioning functional",
	],
	["恢复力|韧性|复原力|心理弹性", "resilience resilient"],
	["睡不着|睡不好|睡眠障碍", "sleep insomnia"],
	["疲惫|疲倦|累不累|很累|容易累", "fatigue tiredness"],
	["情绪|心情", "mood emotional"],
	[
		"锻炼|训练|运动|健身|体育活动|training|exercise|physical activity|workout",
		"exercise activity training",
	],
	["有氧|aerobics", "aerobic"],
	["阻力训练|力量训练|练力量", "resistance strength training"],
	["走路|步行|散步", "walking steps"],
	["乳酸|血乳酸|lactic acid", "lactate lactic"],
	["血液|血中|血清|血浆|blood", "blood circulating serum plasma"],
	["饮食|膳食|吃饭|吃东西|营养|eating|diet", "diet dietary nutrition"],
	["指导|建议|咨询|advice", "advice guidance counseling"],
	["体重|体质量", "weight"],
	["体重指数|体质指数|body mass", "body mass BMI"],
	["脱发|掉发|头发|hair", "alopecia hair loss"],
	["达标|成功|阈值|判定标准|界定", "criteria threshold success"],
	["分级|等级|graded", "grades grading scale"],
	["肿胀|水肿", "edema swelling lymphedema"],
	["病人|患者", "patients"],
	["术后|手术后", "postoperative surgery"],
	["疼不疼|痛感|疼痛", "pain"],
	["晚期肿瘤|早期肿瘤|几期|早期|晚期", "stage"],
	["恶心|呕吐", "nausea vomiting"],
	["不舒服|副作用", "adverse effects events toxicity"],
	["治疗方案|用药方案", "treatment regimen therapy"],
	["花费|费用|经济压力", "financial cost costs"],
	["健康", "health"],
	["日常生活|生活自理", "daily living activities"],
	["病理|组织学", "pathology histology histological"],
	["活检|穿刺", "biopsy"],
	["临床分期|病理分期|分期", "stage staging"],
	["肿块|病灶|瘤体", "tumor tumour lesion"],
	["淋巴结", "node nodes nodal lymph"],
	["复发|再发|复发率", "recurrent recurrence recurrence-free relapse"],
	["初诊|确诊|诊断时", "diagnosis diagnosed"],
	["术前|新辅助", "preoperative neoadjuvant"],
	["辅助治疗|术后辅助", "adjuvant"],
	["生存|存活|survive", "survival survivors survived"],
	["死亡率|病死率", "mortality deaths"],
	["随访期|随访时间|追踪时间", "median duration follow-up"],
	["盲法|双盲|双重盲法|单盲|blinded", "blind masking blinded"],
	["单盲", "single-blind"],
	["双盲|双重盲法", "double-blind"],
	["停药|中断治疗", "discontinuation interrupted discontinued"],
	["安全|毒副作用|副反应", "safety toxicity adverse events"],
	["起始时|开始时|治疗前|初始水平", "baseline pretreatment initial"],
	["不良反应|并发症|并发情况", "adverse events complications"],
	["依从|坚持治疗|按时服药|遵从", "adherence compliance"],
	["在家|居家", "home home-based"],
	["护士|护理", "nursing nurse nurses"],
	["性生活|性功能", "sexual sexuality"],
	["舒适度|幸福感|身心健康", "well-being wellbeing"],
	["抑郁|情绪低落|心情低落", "depression depressive mood"],
	["紧张|担忧|担心|焦虑", "worry anxiety anxious distress"],
	["乏力|没力气|疲累", "fatigue tiredness"],
	["体力活动|身体活动", "physical activity activities"],
	["照护|照料|照顾者|照顾家人", "care caregivers caregiver"],
	["支持|互助|同伴", "support peer"],
	["营养不良", "malnutrition nutritional"],
	["吸烟|抽烟|烟草", "smoking tobacco"],
	["基因|遗传", "genetic gene genes"],
	["匹配|配对|倾向评分", "matching matched propensity"],
	["校正|调整后|混杂", "adjusted adjustment confounding"],
	[
		"问卷|自评|自我报告",
		"self-report self-reported questionnaire questionnaires",
	],
	["量表|评分表|打分|得分", "scores scoring scales scale"],
	["样本数|样本大小|纳入人数", "sample size participants"],
	["回答率|回复率|回收率", "response respondents rate"],
	["不同年龄|年龄段|年龄差异|老年", "age older age-related"],
	["比例|几成|百分之几", "proportion percentages percentage"],
	["多少年|多少个月|几个月", "months years duration"],
	["体力|体能", "physical performance"],
	["中位数|中位值|中值", "median"],
	["置信范围|可信区间|置信限", "confidence interval intervals"],
	["总体评价|整体状况|综合评分", "overall global total"],
	["异质性|一致性", "heterogeneity consistency"],
];

const hints = groups.map(([keys, terms]) => ({
	keys: keys.toLowerCase().split("|"),
	terms: terms.split(" "),
}));

// Match Latin phrases as whole words and Chinese phrases inside continuous text.
// Never derive identifiers or a new question from document text.
export function relatedTerms(question: string) {
	const query = question
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[‐‑‒–—−]/g, "-");
	const words = ` ${query.replace(/[^a-z0-9-]+/g, " ")} `;
	const found = new Map<string, string>();
	for (const hint of hints) {
		const matches = hint.keys.some((key) =>
			/^[a-z]/.test(key) ? words.includes(` ${key} `) : query.includes(key),
		);
		if (!matches) continue;
		for (const term of hint.terms) {
			const lower = term.toLowerCase();
			if (!words.includes(` ${lower} `)) found.set(lower, term);
			if (found.size === 24) return [...found.values()];
		}
	}
	return [...found.values()];
}
