module.exports = app => {
  const {INTEGER, CHAR, STRING, TEXT} = app.Sequelize

  let VerifiedContractSource = app.model.define('verified_contract_source', {
    contractAddress: {
      type: CHAR(20).BINARY,
      primaryKey: true
    },
    fileIndex: {
      type: INTEGER.UNSIGNED,
      primaryKey: true
    },
    path: STRING(512),
    content: TEXT('long')
  }, {freezeTableName: true, underscored: true, timestamps: false})

  return VerifiedContractSource
}
