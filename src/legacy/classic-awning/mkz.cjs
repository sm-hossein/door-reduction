const fs = require('fs');
const path = require('path');
const la = require('./ReductionMethodes/La.cjs')
const table = require('./Table.cjs');
const calc = require('./Calculation.cjs')

async function reduction(FactorDetail) {
    let report = { "Type": FactorDetail["type"] };

    
    // let ClothAdjustmentTemp = 0;
    // if (FactorDetail['defaultClothWidth'] === "-None-" || FactorDetail['defaultClothWidth'] === "46") {
    //     FactorDetail['ActualClothWidth'] = 46
    // } else if (FactorDetail['defaultClothWidth'] === "47") {
    //     FactorDetail['ActualClothWidth'] = 47
    // } else {
    //     ClothAdjustmentTemp = FactorDetail['ActualClothWidth'];
    // }

    if (FactorDetail['type'] === "RETRACTABLE AWNING - ALPINE") {
        FactorDetail['AwningType'] = "Alpine";

    } else if (FactorDetail['type'] === "RETRACTABLE AWNING - SUMMIT") {
        FactorDetail['AwningType'] = "Summit";

    } else if ([
        "RETRACTABLE AWNING - CLASSIC",
        "RETRACTABLE AWNING RECOVER - UPGRADED FABRIC",
        "RETRACTABLE AWNING RECOVER - STANDARD FABRIC"
    ].includes(FactorDetail['type'])) {
        FactorDetail['AwningType'] = "Classic";
    }

    let projection = FactorDetail['ProjectionText'].split("'");
    FactorDetail['ProjectionId'] = parseInt(projection[0] * 12) + parseInt(projection[1]);
    if (FactorDetail['AwningType'] === "Alpine" || FactorDetail['AwningType'] === "Classic"){
        FactorDetail['ProjectionId'] = 'Spettmann'+FactorDetail['ProjectionId'] 
    } else if (FactorDetail['AwningType'] === "Summit"){
        FactorDetail['ProjectionId'] = 'LLAZA' + FactorDetail['ProjectionId'] 
    }
    



    let width = await la.CalcWidth(FactorDetail['Width'])
    report['Widthc'] = width[0] + ' (' + width[1] + ' ft ' + width[2] + ')'
    report['Width'] = await la.CalcWidth(FactorDetail['Width'])
    report['Projection'] = [FactorDetail['ProjectionText'], await la.QtyOfArms(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ProjectionId'], FactorDetail['AwningType'])];
    report['Projectionc'] = FactorDetail['ProjectionText'] + ' - (' + await la.QtyOfArms(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ProjectionId'], FactorDetail['AwningType']) + ' Arms)'
    report['FrameColor'] = FactorDetail['FrameColorText'];
    report['Operator'] = [FactorDetail["OperatorTypeId"], FactorDetail["Side"]];
    report['Operatorc'] = FactorDetail["OperatorTypeId"] + ' (' +  FactorDetail["Side"] + ')';
    report['Motor'] = FactorDetail["MotorText"];
    report['Switch_TX'] = FactorDetail["Switch_TX"] != null ? FactorDetail["Switch_TX"] : "None";
    const motionSensorColor = FactorDetail['FrameColorText'] === "White" ? "White" : "Black";
    report['Controls'] = FactorDetail['MotionSensor'] ? `Motion Sensor (${motionSensorColor})` : "None";
    report['Cord_Plug'] = FactorDetail["PlugOptionText"] != null ? FactorDetail["PlugOptionText"] : "None";
    report['BackBar'] = calc.RoundTOFraction(await la.BackBarLength(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['AwningType']), 16, 0);
    report['BackBarc'] = calc.RoundTOFraction(await la.BackBarLength(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['AwningType']), 16, 0) + ' In.'
    report['FrontBar'] = await la.CalcFrontBar(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['FrontCurtainType'], FactorDetail['AwningType']) 
    // report['FrontBarc'] = await la.CalcFrontBar(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['FrontCurtainType'], FactorDetail['AwningType']) + ' In.'
    let frontbarTemp =  await la.CalcFrontBar(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['FrontCurtainType'], FactorDetail['AwningType']) 
    report['FrontBarc'] = frontbarTemp && frontbarTemp[0] && ( frontbarTemp[0] + 'In.' + (frontbarTemp[1] != '' ? "-" + frontbarTemp[1] : "") )

    report['FrontCurtainType'] = FactorDetail['FrontCurtainType']
    report['FrontCurtainColor'] = FactorDetail['FrontCurtainColor']
    report['FrontCurtainOpenness'] = FactorDetail['FrontCurtainOpenness']
    report['FrontCurtainDropSize'] = FactorDetail['FrontCurtainDropSize']
    report['FrontCurtain'] = FactorDetail['FrontCurtainType'] + (FactorDetail['FrontCurtainColor'] != '-None-' ?  ' - ' + FactorDetail['FrontCurtainColor'] : '') + (FactorDetail['FrontCurtainOpenness'] != '-None-' ? ' - ' + FactorDetail['FrontCurtainOpenness']:'') 
        + (FactorDetail['FrontCurtainDropSize'] != '-None-' ? ' - ' + FactorDetail['FrontCurtainDropSize'] + ' In.' : '')

    report['WinterCover'] = FactorDetail['WinterCover']

    report['RollerTube'] = await la.CalcRollerTube(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['AwningType'])
    report['Attach'] = await la.KnuckleInset(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ProjectionId'], FactorDetail['AwningType'])
    report['Attachc'] = 'Attach knuckles ' + await la.KnuckleInset(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ProjectionId'], FactorDetail['AwningType']) + ' In. from ends of back bar.'
    report['CenterSupport'] = await la.CalcCenterSupport(FactorDetail['Width'])
    report['Hood'] = await la.CalcHood(FactorDetail['Hood'], FactorDetail['Width'])
    // report['WindLegs'] = FactorDetail['WindLegText'] !== "0" ? FactorDetail['WindLegText'] + "\" Wind Support Legs" : "None";
    report['WindLegs'] = FactorDetail['WindLegText'] && FactorDetail['WindLegText'] !== "0" ? (FactorDetail['WindLegText'] + "\" Wind Support Legs") : "None";

    report['Crank'] = FactorDetail["CrankText"] === "-None-" ? "None" : (FactorDetail["CrankText"] !== "Custom" ? FactorDetail["CrankText"] + " ft Standard Crank" : FactorDetail['customcrank'] + " ft Custom Crank")
    report['CustomBrackets'] = FactorDetail["CustomBrackets"] === true ? "Custom Brackets! - See Measure Sheet" : "No Custom Brackets";
    report['TotalYardage'] = await la.TotalYardage(FactorDetail['defaultClothWidth'], FactorDetail['ActualClothWidth'], FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ValSize'], FactorDetail['ProjectionId'], FactorDetail['AwningType'])
    report['Material'] = FactorDetail["Fabric Type"] + " | " + FactorDetail["Fabric Selection"]
    report['Valance'] = [FactorDetail['Valance'], FactorDetail['ValSize']];
    report['Valancec'] = FactorDetail['Valance']+ '-' + FactorDetail['ValSize'] + ' In.';
    report['Binding'] = FactorDetail['Binding'];
    panelsCutLength = await la.CalcPanelCutLength(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ValSize'], FactorDetail['ProjectionId'], FactorDetail['ActualClothWidth'], FactorDetail['AwningType'])
    report['PanelsCutLength'] = await la.CalcPanelCutLength(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ValSize'], FactorDetail['ProjectionId'], FactorDetail['ActualClothWidth'], FactorDetail['AwningType'])
    report['PanelsCutLengthc'] = panelsCutLength[0] + ' Panels at ' + panelsCutLength[1]
    report['FinishedWidth'] = await la.CalcFinishedWidth(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['AwningType']) 
    report['ActualClothWidth'] = FactorDetail['defaultClothWidth'] === "Actual" ? FactorDetail['ActualClothWidth'] + " In. " : "Not Entered";
    report['StripOffset'] = FactorDetail['StripOffset'] !== "" ? FactorDetail['StripOffset'] + " In. " : "Not Entered";
    report['HotKnife'] = await la.ClothAdjustment(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ActualClothWidth'], FactorDetail['StripOffset'], FactorDetail['AwningType'])
    report['QtyOfBrackets'] = FactorDetail['QtyOfBrackets'];
    report['MountHeight'] = FactorDetail['MountHeight'];
    report['ValanceHeight'] = FactorDetail['BottomOfVal'];
    report['MountSurface'] = FactorDetail['SurfaceText'];
    report['MountLocation'] = FactorDetail['TypeText'];
    report['Title'] = await la.CalcTitle(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ProjectionId'], FactorDetail['AwningType'])
    report['Notes'] = FactorDetail['Notes'];
    report['Note'] = FactorDetail['Notes'];
    report['Location'] = FactorDetail['Location'];
    report['Other'] = await la.CalcOther(FactorDetail['FrontCurtainType'], FactorDetail['WinterCover'])
    other = await la.CalcOther(FactorDetail['FrontCurtainType'], FactorDetail['WinterCover'])
    report['Otherc'] = other.filter(n => n != '').join(', ')
    report['InstallTime'] = FactorDetail['OverrideInstallTime'] !== null ? FactorDetail['OverrideInstallTime'] : await la.InstallTime(FactorDetail["type"], FactorDetail["OperatorTypeId"], FactorDetail["SurfaceText"], FactorDetail["WindLegText"], FactorDetail["Hood"],
     FactorDetail["Backboard"], FactorDetail['AwningType'])
    report['InstallTimec'] = FactorDetail['OverrideInstallTime'] !== null ? FactorDetail['OverrideInstallTime'] + ' Hr' : await la.InstallTime(FactorDetail["type"],
     FactorDetail["OperatorTypeId"], FactorDetail["SurfaceText"], FactorDetail["WindLegText"], FactorDetail["Hood"], FactorDetail["Backboard"], FactorDetail['AwningType']) + ' Hr'
    report['MotionSensor'] = FactorDetail['MotionSensor'];
    report['Housing'] = await la.CalcHousing(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['AwningType']);
    report['IsCrossed'] = FactorDetail['Xla'];

    return report;
}

async function measure(FactorDetail) {
    let report = { "Type": FactorDetail["type"] };

    // if (FactorDetail['defaultClothWidth'] === "-None-" || FactorDetail['defaultClothWidth'] === "46") {
    //     FactorDetail['ActualClothWidth'] = 46
    // } else if (FactorDetail['defaultClothWidth'] === "47") {
    //     FactorDetail['ActualClothWidth'] = 47
    // }

    if (FactorDetail['type'] === "RETRACTABLE AWNING - ALPINE") {
        FactorDetail['AwningType'] = "Alpine";

    } else if (FactorDetail['type'] === "RETRACTABLE AWNING - SUMMIT") {
        FactorDetail['AwningType'] = "Summit";

    } else if ([
        "RETRACTABLE AWNING - CLASSIC",
        "RETRACTABLE AWNING RECOVER - UPGRADED FABRIC",
        "RETRACTABLE AWNING RECOVER - STANDARD FABRIC"
    ].includes(FactorDetail['type'])) {
        FactorDetail['AwningType'] = "Classic";
    }

    let projection = FactorDetail['ProjectionText'].split("'");
    FactorDetail['ProjectionId'] = parseInt(projection[0] * 12) + parseInt(projection[1]);
    if (FactorDetail['AwningType'] === "Alpine" || FactorDetail['AwningType'] === "Classic") {
        FactorDetail['ProjectionId'] = 'Spettmann' + FactorDetail['ProjectionId']
    } else if (FactorDetail['AwningType'] === "Summit") {
        FactorDetail['ProjectionId'] = 'LLAZA' + FactorDetail['ProjectionId']
    }

    let IsCrossArms = await la.IsCrossArm(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ProjectionId'], FactorDetail['AwningType'])

    report['Width'] = await la.CalcWidth(FactorDetail['Width'])
    let width = await la.CalcWidth(FactorDetail['Width'])
    report['Widthc'] = width[0] + ' (' + width[1] + ' ft ' + width[2] + ')'
    report['FabricWidth'] = await la.CalcFinishedWidth(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['AwningType']) + ' In.'
    report['Projection'] = FactorDetail['ProjectionText']
    report['MountHeight'] = FactorDetail['MountHeight'];
    report['ValBottom'] = ""
    report['Valance'] = FactorDetail['Valance'] + "- " + FactorDetail['ValSize'] + " In."
    report['Operator'] = [FactorDetail["OperatorTypeId"], FactorDetail["Side"]];
    report['Operatorc'] = FactorDetail["OperatorTypeId"] + ' (' + FactorDetail["Side"] + ')';
    report['Binding'] = FactorDetail['Binding'];
    report['Fabric Selection'] = FactorDetail['Fabric Selection']
    report['Fabric Type'] = FactorDetail['Fabric Type']
    report['Material'] = FactorDetail['Fabric Type'] + ' - ' + FactorDetail['Fabric Selection']

    report['Frame'] = FactorDetail['FrameColorText'];
    report['Motor'] = FactorDetail["MotorText"];
    report['Switch_TX'] = FactorDetail['Switch_TX']
    report['Plug'] = FactorDetail['PlugOptionText']
    report['WindLegs'] = FactorDetail['WindLegText'] && FactorDetail['WindLegText'] !== "0"  ? (FactorDetail['WindLegText'] + "\" Wind Support Legs") : "None";
    report['Crank'] = FactorDetail["CrankText"] === "-None-" ? "None" : (FactorDetail["CrankText"] !== "Custom" ? FactorDetail["CrankText"] + " ft Standard Crank" : FactorDetail['customcrank'] + " ft Custom Crank")
    report['customcrank'] = FactorDetail['customcrank'] ? FactorDetail['customcrank']  : ' '
  
    report['FrontCurtainType'] = FactorDetail['FrontCurtainType']
    report['FrontCurtainColor'] = FactorDetail['FrontCurtainColor']
    report['FrontCurtainOpenness'] = FactorDetail['FrontCurtainOpenness']
    report['FrontCurtainDropSize'] = FactorDetail['FrontCurtainDropSize']
    report['FrontCurtain'] = FactorDetail['FrontCurtainType'] + (FactorDetail['FrontCurtainColor'] != '-None-' ? ' - ' + FactorDetail['FrontCurtainColor'] : '') + (FactorDetail['FrontCurtainOpenness'] != '-None-' ? ' - ' + FactorDetail['FrontCurtainOpenness'] : '')
        + (FactorDetail['FrontCurtainDropSize'] != '-None-' ? ' - ' + FactorDetail['FrontCurtainDropSize'] + ' In.' : '')

    report['WinterCover'] = FactorDetail['WinterCover']
    report['Hood'] = FactorDetail['Hood']
    report['Backboard'] = FactorDetail["Backboard"]
    report['IsCrossArms'] = await la.IsCrossArm(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ProjectionId'], FactorDetail['AwningType'])
    report['CustomBrackets'] = FactorDetail['CustomBrackets'];
    report['QtyOfBrackets'] = FactorDetail['QtyOfBrackets'];
    report['InstallTime'] = FactorDetail['OverrideInstallTime'] !== null ? FactorDetail['OverrideInstallTime'] : await la.InstallTime(FactorDetail["type"], FactorDetail["OperatorTypeId"], FactorDetail["SurfaceText"], FactorDetail["WindLegText"], 
    FactorDetail["Hood"], FactorDetail["Backboard"], FactorDetail['AwningType'])
    report['InstallTimec'] = FactorDetail['OverrideInstallTime'] !== null ? FactorDetail['OverrideInstallTime'] + ' Hrs' : 
    await la.InstallTime(FactorDetail["type"], FactorDetail["OperatorTypeId"], FactorDetail["SurfaceText"], FactorDetail["WindLegText"],
    FactorDetail["Hood"], FactorDetail["Backboard"], FactorDetail['AwningType'])
    report['TotalYardage'] = await la.TotalYardage(FactorDetail['defaultClothWidth'], FactorDetail['ActualClothWidth'], FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ValSize'], FactorDetail['ProjectionId'], FactorDetail['AwningType'])
    report['MountingType'] = FactorDetail['TypeText'];
    report['MountingMaterial'] = FactorDetail['SurfaceText'];
    report['Notes'] = FactorDetail['Notes'];
    report['Note'] = FactorDetail['Notes'];
    report['Location'] = FactorDetail['Location'];
    report['IsCrossed'] = FactorDetail['Xla'];

    return report;
}

async function refresh(FactorDetail) {
    let report = {};
    if (FactorDetail['type'] === "RETRACTABLE AWNING - ALPINE") {
        FactorDetail['AwningType'] = "Alpine";

    } else if (FactorDetail['type'] === "RETRACTABLE AWNING - SUMMIT") {
        FactorDetail['AwningType'] = "Summit";

    } else if ([
        "RETRACTABLE AWNING - CLASSIC",
        "RETRACTABLE AWNING RECOVER - UPGRADED FABRIC",
        "RETRACTABLE AWNING RECOVER - STANDARD FABRIC"
    ].includes(FactorDetail['type'])) {
        FactorDetail['AwningType'] = "Classic";
    }

    let projection = FactorDetail['ProjectionText'].split("'");
    FactorDetail['ProjectionId'] = parseInt(projection[0] * 12) + parseInt(projection[1]);
    if (FactorDetail['AwningType'] === "Alpine" || FactorDetail['AwningType'] === "Classic") {
        FactorDetail['ProjectionId'] = 'Spettmann' + FactorDetail['ProjectionId']
    } else if (FactorDetail['AwningType'] === "Summit") {
        FactorDetail['ProjectionId'] = 'LLAZA' + FactorDetail['ProjectionId']
    }
    
    // report['amir'] = FactorDetail['AwningType']
    report['Motor'] = await la.calcMotorSize(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ProjectionId'], FactorDetail['AwningType'])
    report['QtyOfBrackets'] = await la.QtyOfBrackets(FactorDetail['Width'])
    report['InstallTime'] = FactorDetail['OverrideInstallTime'] !== null ? FactorDetail['OverrideInstallTime'] :
     await la.InstallTime(FactorDetail["type"], FactorDetail["OperatorTypeId"], FactorDetail["SurfaceText"], FactorDetail["WindLegText"], FactorDetail["Hood"], FactorDetail["Backboard"], FactorDetail['AwningType'])
    report['IsCrossArms'] = await la.IsCrossArm(FactorDetail['Width'], FactorDetail['OperatorTypeId'], FactorDetail['ProjectionId'], FactorDetail['AwningType'])
    report['Valance'] = report['IsCrossArms'] ? 11 : 9
    report['debug1'] = await table.GetArmTorque(FactorDetail['ProjectionId'])
    report['debug2'] = FactorDetail['ProjectionId']
    return report;
}

module.exports = async function (context, basicIO) {
    let FactorDetail = JSON.parse(basicIO.getParameter("request_object")['params']['AMPFactorDetail'])
    if (FactorDetail['functionType'] === "reduction") {
        basicIO.write(await reduction(FactorDetail))
    } else if (FactorDetail['functionType'] === "refresh") {
        basicIO.write(await refresh(FactorDetail))
    } else if (FactorDetail['functionType'] === "measure") {
        basicIO.write(await measure(FactorDetail))
    }
}




