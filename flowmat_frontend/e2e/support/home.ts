/*
 * What the home screen says, as the specs that run in an English browser find it. Specs that run in a Korean browser keep
 * their own words.
 */
export const home = {
  greeting: (userName = 'Demo Owner') => `Hello, ${userName}`,
  greetingStart: 'Hello',
  projectName: 'Project name',
  workflowName: 'Flow chart name',
  create: 'Create',
  usage: 'What it is for',
  organization: 'Organization',
  workflows: 'Flow charts',
  erpStart: 'Start with ERP',
  erpHint: 'Opens the partners screen, without a flow chart.',
}
