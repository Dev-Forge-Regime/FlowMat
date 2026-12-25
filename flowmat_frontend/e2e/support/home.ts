/*
 * What the home screen says, as the specs that run in an English browser find it. The screen is not translated yet, so
 * these are still Korean; when it goes through t(), only this file changes with it. Specs that run in a Korean browser
 * keep their own words.
 */
export const home = {
  greeting: (userName = 'Demo Owner') => `안녕하세요, ${userName}님`,
  greetingStart: '안녕하세요',
  projectName: '프로젝트 이름',
  workflowName: '공정도 이름',
  create: '만들기',
  usage: '쓰임',
  organization: '조직',
  workflows: '공정도',
  erpStart: 'ERP로 시작하기',
  erpHint: '공정도 없이 거래처 화면을 엽니다.',
}
