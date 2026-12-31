import { Runtime, RuntimeFamily } from 'aws-cdk-lib/aws-synthetics'

// aws-cdk-lib has no constants for the newest runtimes
export const MULTI_CHECKS_RUNTIME = new Runtime('syn-nodejs-5.4', RuntimeFamily.NODEJS)
export const BROWSER_RUNTIME = new Runtime('syn-nodejs-playwright-9.0', RuntimeFamily.NODEJS)
