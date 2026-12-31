import { Duration } from 'aws-cdk-lib'
import type { LifecycleRule } from 'aws-cdk-lib/aws-s3'
import { Runtime, RuntimeFamily } from 'aws-cdk-lib/aws-synthetics'

// aws-cdk-lib has no constants for the newest runtimes
export const MULTI_CHECKS_RUNTIME = new Runtime('syn-nodejs-5.4', RuntimeFamily.NODEJS)
export const BROWSER_RUNTIME = new Runtime('syn-nodejs-playwright-9.0', RuntimeFamily.NODEJS)

// Same as how long CloudWatch keeps the runs by default
export const CANARY_RESULTS_EXPIRY: LifecycleRule[] = [{ expiration: Duration.days(31) }]
