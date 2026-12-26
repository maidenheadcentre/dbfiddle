#!/bin/bash
aws cloudformation deploy --stack-name fiddle-backup --template-file backup.yaml --capabilities CAPABILITY_IAM --region eu-west-2
