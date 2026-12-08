const fs = require('fs');
const path = require('path')
let methods = {};

methods.GetOperatorBackAdj = async (id, awningType) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/operators.json'))
    
    let operator = JSON.parse(data);
    let wanted = operator.find(function (op) {
        return (op.AwningType === awningType && op.OperatorTypeId === id);
     });
     
     return wanted["Back Adjustment"]
};

methods.GetArmFoldedLength = async (id) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/arms.json'))
    let arms = JSON.parse(data);
    let wanted = arms.find(function (arm) {
        return (arm.id === id);
    });
    return wanted.FoldedLength
};

methods.GetOperatorRollerAdj = async (OperatorTypeId,awningType) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/operators.json'))
    let OperatorTypes = JSON.parse(data);
    let wanted = OperatorTypes.find(function (op) {
        return (op.OperatorTypeId === OperatorTypeId && op.AwningType === awningType);
    });
    return wanted['Roller Adjustment']
};


methods.GetStockFabricDefaultWidth = async (id) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/StockFabrics.json'))
    let StockFabrics = JSON.parse(data);
    let wanted = StockFabrics.find(function (sf) {
        return (sf.id === id);
    });
    if (wanted)
        return wanted.DefaultWidth
    else
        return 0
};

methods.GetStockFabricDescription = async (id) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/StockFabrics.json'))
    let StockFabrics = JSON.parse(data);
    let wanted = StockFabrics.find(function (sf) {
        return (sf.id === id);
    });
    if (wanted)
        return wanted.Description
    else
        return 0
};

//methods.GetOperatorDescription = async (id,awningType) => {
//    let data = await fs.readFileSync(path.join(__dirname, './Jsons/operators.json'))
//    let operators = JSON.parse(data);
//    let wanted = operators.find(function (operator) {
//        return (operator.id === id && operator.AwningType === awningType);
//    });
//    if (wanted)
//        return wanted.Description
//    else
//        return 0
//};

methods.GetArmTorque = async (id) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/arms.json'))
    let arms = JSON.parse(data);
    let wanted = arms.find(function (arm) {
        return (arm.id === id);
    });
    // return wanted
    if (wanted)
        return wanted.Torque
    else
        return 0
};

//methods.GetOperatorPswTubeAdj = async (id, awningType) => {
//    let data = await fs.readFileSync(path.join(__dirname, './Jsons/operators.json'))
//    let operators = JSON.parse(data);
//    let wanted = operators.find(function (operator) {
//        return (operator.id === id && operator.AwningType === awningType);
//    });
//    if (wanted)
//        return wanted.PswTubeAdj
//    else
//        return 0
//};

methods.GetArmPanelLength = async (id) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/arms.json'))
    let arms = JSON.parse(data);
    let wanted = arms.find(function (arm) {
        return (arm.id === id);
    });
    if (wanted)
        return wanted.PanelLength
    else
        return 0
};

methods.getAwningTypesDefaultInstallTime = async (awType) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/awning.json'))
    let arms = JSON.parse(data);
    
    let wanted = arms.find(function (arm) {
        return (arm.awType === awType);
    });
    if (wanted)
        return wanted.defaultInstallTime
    else
        return 0
};

methods.GetOperatorInstallTime = async (OperatorTypeId,awningType) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/operators.json'))
    let operator = JSON.parse(data);
    let wanted = operator.find(function (operator) {
        return (operator.OperatorTypeId === OperatorTypeId && operator.AwningType === awningType);
    }); awningType
    return wanted.InstallTime
};

methods.getSurfaceTime = async (MountSurfaceDescription) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/surface.json'))
    let arms = JSON.parse(data);
    let wanted = arms.find(function (arm) {
        return (arm.MountSurfaceDescription === MountSurfaceDescription);
    });
    if (wanted)
        return wanted.MountSurfaceTime
    else
        return 0
};

methods.GetMotorName = async (OperatorTypeId, motorSize) => {
    let data = await fs.readFileSync(path.join(__dirname, './Jsons/motorList.json'))
    let motorList = JSON.parse(data);
    let wanted = motorList.find(function (op) {
        return (op.OperatorTypeId === OperatorTypeId && op['Motor Size'] === motorSize);
    });
    return wanted['Motor Name']
};
module.exports = methods;


