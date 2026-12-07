module.exports = app => {
  const {INTEGER, CHAR, STRING, TEXT, BLOB, BOOLEAN, ENUM} = app.Sequelize

  let VerifiedContract = app.model.define('verified_contract', {
    contractAddress: {
      type: CHAR(20).BINARY,
      primaryKey: true
    },
    name: STRING(128),
    fileName: STRING(512),
    language: STRING(16),
    inputType: {
      type: ENUM,
      values: ['single-file', 'standard-json']
    },
    compilerVersion: STRING(64),
    optimizationEnabled: BOOLEAN,
    optimizationRuns: INTEGER.UNSIGNED,
    evmVersion: {
      type: STRING(32),
      allowNull: true
    },
    license: {
      type: STRING(64),
      allowNull: true
    },
    matchType: {
      type: ENUM,
      values: ['exact', 'partial']
    },
    creationMatch: {
      type: ENUM,
      values: ['exact', 'partial'],
      allowNull: true
    },
    constructorArguments: {
      type: BLOB('medium'),
      allowNull: true
    },
    abi: TEXT('long'),
    settings: TEXT('long'),
    verifiedAt: INTEGER.UNSIGNED
  }, {freezeTableName: true, underscored: true, timestamps: false})

  VerifiedContract.associate = () => {
    const {Contract, VerifiedContractSource} = app.model
    Contract.hasOne(VerifiedContract, {as: 'verification', foreignKey: 'contractAddress'})
    VerifiedContract.belongsTo(Contract, {as: 'contract', foreignKey: 'contractAddress'})
    VerifiedContract.hasMany(VerifiedContractSource, {as: 'sources', foreignKey: 'contractAddress'})
    VerifiedContractSource.belongsTo(VerifiedContract, {as: 'verification', foreignKey: 'contractAddress'})
  }

  return VerifiedContract
}
