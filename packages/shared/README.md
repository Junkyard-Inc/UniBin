From either side, bun add @unibin/shared (workspace-local install, it just registers the link, doesn't fetch from npm). 

Or, if workspace resolution is already automatic, add it to dependencies manually:

```typescript
  // packages/backend/package.json
  "dependencies": {
    "@unibin/shared": "workspace:*"
  }
  
  // packages/frontend/package.json
  "dependencies": {
    "@unibin/shared": "workspace:*"
  }
```
Then the backend's response.ts imports Wrapped from @unibin/shared, and the frontend's binsService.ts imports unwrap from @unibin/shared.
No cross-package relative paths, no bundling risk.
