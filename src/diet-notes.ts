/**
 * 飲食說明: the box that opens beside a diet's name in 保健提示 on the 憑單 page (115/12/22 藥師定稿). Text only, no DOM.
 * Keys are the names in docs/reference/supplement-hints.csv, written exactly as there; 幫助 and 注意 retell that table's
 * 建議/不反對 and 謹慎/避免 rows, so a new row for a diet asks for this text to be read again (tests/diet-notes.test.ts checks
 * that every diet in the table has a note). 餐盤 marked 換算 is worked out from the diet's own advice, not an official plate.
 * 先確認 names what a prescription seldom shows, to ask the patient before advising.
 */
export interface DietNote {
  /** 餐盤比例. */
  plate: string;
  /** 概念: how to eat. */
  concept: string;
  /** 幫助: why 可 or 平. */
  help: string;
  /** 注意: why 慎 or 避. */
  caution: string;
  /** 先確認: what to ask the patient first. */
  confirm: string;
}

/** The rows of the box, in order, with their labels. */
export const DIET_NOTE_ROWS: { key: keyof DietNote; label: string }[] = [
  { key: 'plate', label: '餐盤' }, { key: 'concept', label: '概念' }, { key: 'help', label: '幫助' },
  { key: 'caution', label: '注意' }, { key: 'confirm', label: '先確認' },
];

export const DIET_NOTES: Record<string, DietNote> = {
  得舒飲食: {
    plate: '半盤蔬果、1/4 全穀、1/4 豆魚蛋肉，加一杯低脂奶（換算）。',
    concept: '多蔬果、全穀、低脂乳品，少鹽、少紅肉和甜食。',
    help: '降血壓證據最強，高血壓、血壓偏高列可。高血脂、糖尿病與前期、痛風、腎結石、心腦血管、心衰竭、肥胖、早期腎病等列平。',
    caution: '鉀和磷高，透析、腎病 4–5 期、高血鉀列避；腎病 3 期或未分期、糖尿病腎病變、保鉀藥、鉀補充要抽血看鉀。用鋰鹽不要突然減鹽，用 warfarin 深綠蔬菜量保持穩定，低血鈉限鈉可能加重。',
    confirm: '最近抽血的鉀和腎功能。',
  },
  '地中海飲食(無酒)': {
    plate: '半盤蔬菜、1/4 全穀、1/4 魚或豆類，用橄欖油烹調（換算）。',
    concept: '以蔬果、全穀、豆類、魚和橄欖油為主，少紅肉和加工食品，這版不含紅酒。',
    help: '冠心病、第 2 型糖尿病與前期、脂肪肝列可。中風、高血壓、高血脂、肥胖、憂鬱、發炎性腸道疾病、懷孕（選低汞魚）、早期腎病等列平。',
    caution: '沒有避。用 warfarin 維生素 K 攝取保持穩定、改飲食時多驗 INR；腎病 4–5 期、透析、高血鉀要依抽血調整蔬果堅果；用 MAO 抑制劑、linezolid 少吃熟成起司和醃肉；堅果、魚類海鮮過敏要避開。',
    confirm: '食物過敏、最近抽血的鉀。',
  },
  '低 FODMAP 飲食': {
    plate: '沒有固定比例，照「我的餐盤」吃，只換掉易發酵的食物。',
    concept: '暫時少吃洋蔥、大蒜、小麥、牛奶等易發酵食物，4～6 週後逐項加回，找出自己不能吃的。',
    help: '腸躁症列可。功能性腹瀉或腹脹、功能性消化不良，以及發炎性腸道疾病緩解期、乳糜瀉無麩質後、子宮內膜異位症仍有腸胃症狀時列平。',
    caution: '飲食失調列避。未滿 20 歲、懷孕要營養師帶；營養不良或體重減輕先找原因；癌症、肝硬化、透析營養不良風險高，列慎。',
    confirm: '有無懷孕、飲食失調、近期體重下降。',
  },
  低醣飲食: {
    plate: '半盤非澱粉類蔬菜、1/4 蛋白質、1/4 以下主食（糖尿病餐盤法）。',
    concept: '減少飯、麵、麵包和甜食，用蔬菜和蛋白質補足。',
    help: '第 2 型糖尿病、糖尿病前期列可。肥胖、高三酸甘油酯、脂肪肝、多囊性卵巢列平。',
    caution: 'SGLT2 抑制劑（酮酸中毒）、懷孕、腎病 4–5 期或透析、飲食疾患列避。用胰島素、磺醯脲類、glinide 要先和醫師調藥防低血糖；第 1 型糖尿病要配合胰島素並驗酮；腎病 3 期、糖尿病腎病變蛋白質不要跟著加多；腎結石多喝水、不要做到生酮；家族性高膽固醇追蹤 LDL。',
    confirm: '有無懷孕、飲食疾患。',
  },
  '低 GI 飲食': {
    plate: '半盤蔬菜、1/4 蛋白質、1/4 主食，主食選低 GI 種類（糖尿病餐盤法）。',
    concept: '主食改選糙米、燕麥、全麥、豆類等血糖升得慢的種類，總量照舊控制。',
    help: '第 1、2 型糖尿病列可，第 1 型醣量照常、配合胰島素。糖尿病前期、妊娠糖尿病、懷孕、肥胖、高血脂、脂肪肝、多囊性卵巢、痤瘡列平。',
    caution: '飲食疾患列避。胃輕癱高纖可能加重脹吐，改軟質小顆粒；腎病 4–5 期、透析、高血鉀要依抽血調整全穀豆類。',
    confirm: '飲食疾患、飯後有無脹吐。',
  },
  植物性飲食: {
    plate: '半盤蔬果、1/4 全穀、1/4 豆類或豆製品（換算）。',
    concept: '以蔬果、全穀、豆類、堅果為主，減少肉類，全素要補 B12。',
    help: '高血脂、糖尿病與前期列可。高血壓、肥胖、心腦血管、痛風、腎結石、憩室、慢性腎病、類風濕關節炎列平。',
    caution: '高血鉀、飲食障礙列避。長期 metformin、骨質疏鬆、缺鐵或 B12 貧血、懷孕哺乳、10 歲以下、營養不良或肌少，B12、鐵、鈣、蛋白質要補足；保鉀藥、鉀補充、腎病 3 期以上、透析要抽血看鉀；用 warfarin 深綠蔬菜量保持穩定。',
    confirm: '是否全素、有無懷孕或哺乳、飲食障礙。',
  },
  高蛋白飲食: {
    plate: '蛋白質、蔬菜、主食各約 1/3（換算）。',
    concept: '每餐都有蛋、豆、魚、肉或乳品，65 歲以上每公斤每天約 1.0–1.2 克，搭配活動。',
    help: '65 歲以上、肌少衰弱、營養不良、透析（腎臟科定量）、肝硬化（分次吃、睡前點心）、壓瘡列可。癌症治療中、骨鬆、肥胖、GLP-1 減重中、COPD 體重偏低、髖部骨折列平。',
    caution: '腎病 3–5 期未透析、苯酮尿症、尿素循環異常列避。早期腎病、糖尿病腎病變、蛋白尿每公斤不超過 1.3 克；痛風選奶蛋豆；腎結石少非乳類動物蛋白；levodopa 蛋白與服藥錯開；腎移植依移植團隊；懷孕均衡補充，不用高蛋白配方。',
    confirm: '腎功能（65 歲以上單靠年齡就列可）、有無懷孕。',
  },
  低嘌呤飲食: {
    plate: '沒有固定比例，照「我的餐盤」吃，蛋白質多選蛋、奶和豆製品。',
    concept: '少吃內臟、海鮮、紅肉、濃肉湯、酒和含糖飲料，多喝水。',
    help: '痛風、高尿酸血症列可，腎結石列平。',
    caution: '飲食疾患列避。腎病 4–5 期、透析、高血鉀，奶豆的鉀磷要依抽血調整；營養不良或體重減輕不要因限肉吃太少蛋白質。',
    confirm: '飲食疾患、近期體重下降。',
  },
};

/** The note for a supplement name in 保健提示, or undefined when it is not one of the diets. */
export function dietNote(name: string): DietNote | undefined {
  return Object.hasOwn(DIET_NOTES, name) ? DIET_NOTES[name] : undefined;
}
