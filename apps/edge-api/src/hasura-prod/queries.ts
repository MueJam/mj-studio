export const LIST_PROJECTS_QUERY = `
query GetProjects($userId: uuid!) {
  Voice_Studio_projects(
    where: { user_id: { _eq: $userId } }
    order_by: { crated_at: desc }
  ) {
    id
    name
    description
    crated_at
    blocks_json
    book_URL
    user_id
  }
}
`;

export const GET_USER_USAGE_QUERY = `
query GetUserUsage($userId: uuid!) {
  Voice_Studio_projects_aggregate(where: { user_id: { _eq: $userId } }) {
    aggregate { count }
  }
}
`;

export const GET_PROJECT_QUERY = `
query GetStudioProject($id: uuid!, $userId: uuid!) {
  Voice_Studio_projects(
    where: { id: { _eq: $id }, user_id: { _eq: $userId } }
    limit: 1
  ) {
    id
    name
    description
    crated_at
    blocks_json
    book_URL
    user_id
  }
}
`;

export const INSERT_PROJECT_MUTATION = `
mutation InsertProjects($desc: String, $projectName: String, $createdAt: timestamptz!, $userId: uuid!) {
  insert_Voice_Studio_projects(
    objects: {
      description: $desc
      name: $projectName
      crated_at: $createdAt
      user_id: $userId
    }
  ) {
    returning { id name description crated_at user_id }
  }
}
`;

export const UPDATE_PROJECT_MUTATION = `
mutation UpdateProject($id: uuid!, $name: String, $description: String) {
  update_Voice_Studio_projects_by_pk(
    pk_columns: { id: $id }
    _set: { name: $name, description: $description }
  ) {
    id
    name
    description
    crated_at
  }
}
`;

export const UPDATE_PROJECT_BLOCKS_CAS_MUTATION = `
mutation UpdateProjectBlocksCas($id: uuid!, $userId: uuid!, $expectedRevision: Int!, $blocksJson: jsonb!) {
  update_Voice_Studio_projects(
    where: {
      id: { _eq: $id }
      user_id: { _eq: $userId }
      blocks_json: { _contains: { revision: $expectedRevision } }
    }
    _set: { blocks_json: $blocksJson }
  ) {
    affected_rows
    returning { id name description crated_at blocks_json book_URL user_id }
  }
}
`;

export const UPDATE_PROJECT_BLOCKS_INITIAL_CAS_MUTATION = `
mutation UpdateProjectBlocksInitialCas($id: uuid!, $userId: uuid!, $blocksJson: jsonb!) {
  update_Voice_Studio_projects(
    where: {
      id: { _eq: $id }
      user_id: { _eq: $userId }
      _or: [
        { blocks_json: { _is_null: true } }
        { blocks_json: { _contains: { revision: 0 } } }
        { _not: { blocks_json: { _has_key: "revision" } } }
      ]
    }
    _set: { blocks_json: $blocksJson }
  ) {
    affected_rows
    returning { id name description crated_at blocks_json book_URL user_id }
  }
}
`;

export const GET_PROJECT_ASSETS_QUERY = `
query GetProjectAssets($projectId: uuid!) {
  Voice_Studio_Asset(where: { project_id: { _eq: $projectId } }) {
    id
    project_id
    image_url
    video_url
    voice_url
  }
}
`;

// Server-side admin secret ONLY (after ownership check) — delete_Voice_Studio_projects_by_pk
// is NOT exposed to the `user` role in Hasura Production.
export const DELETE_PROJECT_AND_RELATIONS_MUTATION = `
mutation DeleteProjectAndRelations($id: uuid!) {
  delete_Voice_Studio_blocks(where: { project_id: { _eq: $id } }) { affected_rows }
  delete_Voice_Studio_Asset(where: { project_id: { _eq: $id } }) { affected_rows }
  delete_Voice_Studio_projects_by_pk(id: $id) { id }
}
`;

export const INSERT_ASSET_MUTATION = `
mutation InsertAsset($image_url: jsonb, $video_url: jsonb, $voice_url: jsonb, $project_id: uuid) {
  insert_Voice_Studio_Asset(
    objects: {
      image_url: $image_url
      video_url: $video_url
      voice_url: $voice_url
      project_id: $project_id
    }
  ) {
    returning { id project_id image_url video_url voice_url }
  }
}
`;

export const DELETE_ASSET_MUTATION = `
mutation DeleteAsset($id: uuid!) {
  delete_Voice_Studio_Asset_by_pk(id: $id) { id }
}
`;

export const GET_ASSET_PROJECT_QUERY = `
query GetAssetOwner($id: uuid!) {
  Voice_Studio_Asset_by_pk(id: $id) { id project_id }
}
`;

export const GET_SHARED_WALLET_QUERY = `
query GetSharedMuejamWallet($userId: uuid!) {
  libaray_user_wallets_by_pk(user_id: $userId) {
    balance_egp
    updated_at
  }
  libaray_wallet_transactions(
    where: { user_id: { _eq: $userId } }
    order_by: { created_at: desc }
    limit: 50
  ) {
    id type amount_egp method reference status description created_at
  }
  libaray_referral_codes_by_pk(user_id: $userId) { code }
  libaray_referrals(
    where: { referrer_user_id: { _eq: $userId } }
    order_by: { created_at: desc }
    limit: 50
  ) {
    id referrer_user_id referred_user_id referral_code referred_role
    credits_awarded referred_bonus_credits status created_at
  }
  Voice_Studio_credit_wallets(
    where: { user_id: { _eq: $userId } }
    order_by: { period: desc }
    limit: 1
  ) {
    id period plan monthly_credits used_credits reserved_credits
  }
  Voice_Studio_payments(
    where: { user_id: { _eq: $userId } }
    order_by: { created_at: desc }
    limit: 50
  ) {
    id plan_id amount currency payment_method transaction_id
    paymob_transaction_id status created_at
  }
}
`;
