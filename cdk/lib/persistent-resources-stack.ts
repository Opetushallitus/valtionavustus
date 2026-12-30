import * as cdk from 'aws-cdk-lib'
import { Environment } from './va-env-stage'
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs'
import { aws_kms, aws_s3, Duration, RemovalPolicy } from 'aws-cdk-lib'
import { Secret } from 'aws-cdk-lib/aws-secretsmanager'
import { BlockPublicAccess, Bucket } from 'aws-cdk-lib/aws-s3'
import { PolicyStatement, ServicePrincipal } from 'aws-cdk-lib/aws-iam'

export class PersistentResourcesStack extends cdk.Stack {
  databasePasswordSecret: Secret
  pagerdutyApiSecrets: Secret
  pagerdutyCloudwatchSecrets: Secret
  pagerdutyHealthSecrets: Secret
  ansibleVaultSecrets: Secret
  applicationLogGroup: LogGroup
  loadBalancerAccessLogBucket: Bucket
  cdnAccessLogBucket: Bucket

  constructor(
    scope: Environment,
    id: string,
    storageEncryptionKey: aws_kms.Key,
    props?: cdk.StackProps
  ) {
    super(scope, id, props)

    // This password has been manually set using psql-va-[env].sh and CREATE USER 'va_application'
    this.databasePasswordSecret = new Secret(this, 'va-db-user-password', {
      secretName: '/db/password',
      description: 'Valtionavustukset application DB password (username va_application)',
      generateSecretString: {
        passwordLength: 64,
        requireEachIncludedType: true,
        includeSpace: false,
        excludePunctuation: true,
      },
      removalPolicy: RemovalPolicy.RETAIN,
    })

    this.applicationLogGroup = new LogGroup(this, 'va-log-group', {
      logGroupName: '/fargate/valtionavustukset-application',
      encryptionKey: storageEncryptionKey,
      retention: RetentionDays.ONE_YEAR,
      removalPolicy: RemovalPolicy.RETAIN,
    })

    this.loadBalancerAccessLogBucket = new Bucket(this, 'alb-access-logs', {
      bucketName: `oph-va-loadbalancer-access-logs-${scope.env}`,
      encryption: aws_s3.BucketEncryption.S3_MANAGED,
      lifecycleRules: [
        {
          enabled: true,
          expiration: Duration.days(365),
        },
      ],
    })

    this.cdnAccessLogBucket = new Bucket(this, 'cdn-access-logs', {
      bucketName: `oph-va-cdn-access-logs-${scope.env}`,
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: aws_s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      lifecycleRules: [{ expiration: Duration.days(365) }],
    })
    this.cdnAccessLogBucket.addToResourcePolicy(
      new PolicyStatement({
        principals: [new ServicePrincipal('delivery.logs.amazonaws.com')],
        actions: ['s3:PutObject'],
        resources: [this.cdnAccessLogBucket.arnForObjects('*')],
        conditions: {
          StringEquals: {
            's3:x-amz-acl': 'bucket-owner-full-control',
            'aws:SourceAccount': this.account,
          },
          ArnLike: {
            'aws:SourceArn': `arn:aws:logs:us-east-1:${this.account}:delivery-source:*`,
          },
        },
      })
    )

    /* Manually set via AWS Console */
    this.pagerdutyApiSecrets = new Secret(this, 'pagerduty-events-api-secrets', {
      secretName: '/pagerduty/events_api',
      description: 'Secrets for creating Pagerduty alerts via Events API v2',
      removalPolicy: RemovalPolicy.RETAIN,
    })

    /* Manually set via AWS Console */
    this.pagerdutyCloudwatchSecrets = new Secret(this, 'pagerduty-cloudwatch-secrets', {
      secretName: '/pagerduty/cloudwatch',
      description:
        'Integration url for the Pagerduty CloudWatch integration, used by SNS alarm actions',
      removalPolicy: RemovalPolicy.RETAIN,
    })

    /* Manually set via AWS Console: { "url": "<AWS Health vendor integration URL>" } */
    this.pagerdutyHealthSecrets = new Secret(this, 'pagerduty-health-secrets', {
      secretName: '/pagerduty/health',
      description: 'Integration url for the PagerDuty AWS Health Dashboard integration',
      removalPolicy: RemovalPolicy.RETAIN,
    })

    this.ansibleVaultSecrets = new Secret(this, 'application-configuration-secrets', {
      secretName: '/application/config_secrets',
      description: 'Secrets migrated from Ansible Vaults',
      removalPolicy: RemovalPolicy.RETAIN,
    })
  }
}
