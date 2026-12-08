const calculation = require('./../Calculation.cjs');
const table = require('./../Table.cjs');
let methods = {};

methods.CalcWidth = async (width) => {
    let firstSection = calculation.RoundTOFraction(width, 8, 0);
    let secondSection = Math.round(width / 12 + 0.5001) - 1;
    let thirdSection = calculation.RoundTOFraction(width - secondSection * 12, 8, 0);
    return [firstSection, secondSection, thirdSection]
}

methods.QtyOfArms = async (width, operatorId, projectionId, awningType) => {
    if (width <= 240) return (2);

    let usableBackBarLength = await methods.BackBarLength(width, operatorId, awningType)

    usableBackBarLength -= 2.25;
    let foldedLength = await table.GetArmFoldedLength(projectionId)
    let armSpace = foldedLength + 1.125;

    let desiredQtyOfArms = width <= 312 ? 3 : 4;
    // 12 & 13 foot projection awnings don't go to 4 arms, due to the weight, suggested by Joe
    // if ((desiredQtyOfArms = 4) && ((projectionId == "Spettmann144") || (projectionId == "Spettmann156"))){
    //     desiredQtyOfArms=3;   
    // }


    let maxQtyOfArms = calculation.Round(usableBackBarLength / armSpace, 0, 2);

    if (desiredQtyOfArms <= maxQtyOfArms) {
        return desiredQtyOfArms;
    } else {
        return maxQtyOfArms;
    }
}

methods.BackBarLength = async (width, operatorId, awningType) => {
    let backAdjustment = await table.GetOperatorBackAdj(operatorId, awningType)
    // return backAdjustment
    return (width - backAdjustment)
}

methods.CalcFrontBar = async (laWidth, operatorId, frontCurtainType, awningType) => {
    let RollerTubeLength = await methods.RollerTubeLength(laWidth, operatorId, awningType)
    //RollerTubeLength += 0.25, Joe Said the front bar should be the same size of the Rollertube
    let first = calculation.RoundTOFraction(RollerTubeLength, 16, 0)
    let second = (frontCurtainType == "Upgraded") ? "1.5 In. RETRACTABLE FRONT CURTAIN" : "";
    return ([first, second]);
}

methods.RollerTubeLength = async (width, operatorId, awningType) => {
    let rollerAdjustment = await table.GetOperatorRollerAdj(operatorId, awningType)
    return (width - rollerAdjustment);
}

methods.CalcRollerTube = async (width, operatorId, awningType) => {
    let RollerTubeLength = await methods.RollerTubeLength(width, operatorId, awningType)
    return (calculation.RoundTOFraction(RollerTubeLength, 16, 0)+" -78 mm");
}
//Classic Awning don't have housing, the Alpine Awnig need to be reduced by 4.5
methods.CalcHousing = async (width, operatorId, awningType) => {
    if (awningType == "Alpine"){
        return (calculation.RoundTOFraction((width - 4.5), 16, 0));
    } else if (awningType == "Summit"){
        return (calculation.RoundTOFraction((width - 3.125), 16, 0));
    } else{
        return ("None");
    }

    
}

methods.KnuckleInset = async (laWidth, operatorId, projectionId, awningType) => {
    //'All cross-arm awnings have 5" inset
    let IsCrossArm = await methods.IsCrossArm(laWidth, operatorId, projectionId, awningType)
    if (IsCrossArm) {
        return ("5.25")
    } else {
        let usableBackBarLength = await methods.BackBarLength(laWidth, operatorId, awningType)
        //Usable backbar is where we would like to set the knuckles that's 5.25 from each side
        usableBackBarLength -= 10.5
        let foldedLength = await table.GetArmFoldedLength(projectionId)
        //Arm space is the size of the arm + 2.25 for the knuckle and 0.5 for space between arms
        let armSpace = foldedLength + 2.75;
        let armQty = await methods.QtyOfArms(laWidth, operatorId, projectionId, awningType)
        if (usableBackBarLength >= armSpace * armQty + 13.5) {
            return ("12")
        } else {
            return (calculation.RoundTOFraction((usableBackBarLength - armQty * armSpace) / 2 + 5.25, 8, 2));
        }
    }
}

methods.IsCrossArm = async (laWidth, operatorId, projectionId, awningType) => {
    //'No awnings wider than 16' are cross-arm
    if (laWidth > 192) {
        return false
    } else {
        let usableBackBarLength = await methods.BackBarLength(laWidth, operatorId, awningType)
        //Usable backbar is where we would like to set the knuckles that's 5.25 from each side
        usableBackBarLength -= 10.5
        let foldedLength = await table.GetArmFoldedLength(projectionId)
        //Arm space is the size of the arm + 2.25 for the knuckle and 0.5 for space between arms 
        let armSpace = foldedLength + 2.75;
        return (usableBackBarLength / armSpace < 2);
    }
}

methods.CalcCenterSupport = async (laWidth) => {
    return (laWidth > 312 ? "2 Roller Supports" : laWidth > 239 ? "1 Roller Support" : "None");
}

methods.CalcHood = async (hood, laWidth) => {
    if (hood) {
        return ((parseFloat(laWidth) + 2) + " in. hood and End Caps");
    } else {
        return ("None");
    }
}

methods.TotalYardage = async (defaultClothWidth, clothWidth, width, operatorId, valanceSize, projId, awningType) => {
    let dblWidth = defaultClothWidth;
    if (clothWidth != null && clothWidth > 0) dblWidth = clothWidth;
    let ClothLength = await methods.ClothLength(valanceSize, projId)
    let FinalPanels = await methods.FinalPanels(dblWidth, width, operatorId, awningType)
    return (calculation.RoundTO(ClothLength * FinalPanels / 36, 0.5, 1))
}

methods.FinalPanels = async (clothWidth, width, operatorId, awningType) => {
    let seams = 0;
    let overlap = 1;
    let hems = 2.5;
    let targetWidth = await methods.RollerTubeLength(width, operatorId, awningType) - 0.5
    if (clothWidth <= 0) clothWidth = 46;
    let panelWidth = clothWidth - hems;
    while (panelWidth < targetWidth) {
        seams += 1;
        panelWidth = (clothWidth * (seams + 1)) - (seams * overlap) - hems;
    }
    return (seams + 1);
}

methods.CalcPanelCutLength = async (width, operatorId, valSize, projectionId, clothWidth, awningType, valanceType) => {
    let FinalPanels = await methods.FinalPanels(clothWidth, width, operatorId, awningType)
    let ClothLength = await methods.ClothLength(valSize, projectionId, valanceType)
    return ([FinalPanels, ClothLength]);
}

methods.ClothLength = async (valanceSize, projId, valanceType) => {
    let valanceAdjustment = valanceSize;
    if (valanceType === "-None-") valanceAdjustment = 0;
    let panelLength = await table.GetArmPanelLength(projId)
    return (parseInt(panelLength) + parseInt(valanceAdjustment));
}

methods.CalcFinishedWidth = async (laWidth, operatorId, awningType) => {
    let RollerTubeLength = await methods.RollerTubeLength(laWidth, operatorId, awningType)
    let FinishedWidth = RollerTubeLength - 0.5
    if (operatorId === "No Motor - Recover")
        FinishedWidth = RollerTubeLength - 0.25

    return (calculation.RoundTOFraction(FinishedWidth, 8, 0))
}

methods.ClothAdjustment = async (unitWidth, operatorId, clothWidth, stripeOffset, awningType) => {
    let hems = 2.5;
    let overlap = 1;
    if (clothWidth === 0 || clothWidth === null) {
        return ""
    } else {
        let FinalPanels = await methods.FinalPanels(clothWidth, unitWidth, operatorId, awningType)
        let seams = FinalPanels - 1;
        let targetWidth = await methods.RollerTubeLength(unitWidth, operatorId, awningType)
        let totalAdjustment = (seams + 1) * clothWidth - hems - (seams * overlap) - targetWidth;
        if (stripeOffset > 0 && stripeOffset <= totalAdjustment - 1) {
            return (calculation.RoundTOFraction(totalAdjustment / 2 + stripeOffset / 2, 8, 0) + "'', " + calculation.RoundTOFraction(totalAdjustment / 2 - stripeOffset / 2, 8, 0) + "''")
        } else if (stripeOffset > 0 || totalAdjustment < 1) {
            return (calculation.RoundTOFraction(totalAdjustment, 8, 0) + "'', 0''");
        } else {
            return (calculation.RoundTOFraction(totalAdjustment / 2, 8, 0) + "'', " + calculation.RoundTOFraction(totalAdjustment / 2, 8, 0) + "''")
        }
    }
}

methods.CalcTitle = async (detailsWidth, operatorid, projectionId, awningType) => {
    let IsCrossArm = await methods.IsCrossArm(detailsWidth, operatorid, projectionId, awningType)
    return (IsCrossArm ? "Cross-Arm Retractable" : "Standard Retractable")
}

methods.CalcOther = async (frontCurtainType, winterCover) => {
    return ([(frontCurtainType == "Upgraded" ? "RETRACTABLE FRONT CURTAIN " : ""), (winterCover ? "WINTER COVER" : "")])
}

methods.InstallTime = async (awType, opId, MountSurfaceDescription, Legs, Hood, Board, awningType) => {
    let tempTime = 0
    let DefaultInstallTime = await table.getAwningTypesDefaultInstallTime(awType)
    tempTime = DefaultInstallTime
    let OPInstallTime = await table.GetOperatorInstallTime(opId, awningType)
    tempTime += OPInstallTime
    if (MountSurfaceDescription) {
        let MountSurfaceTime = await table.getSurfaceTime(MountSurfaceDescription)
        tempTime += MountSurfaceTime
    }
    if (Legs !== "0") tempTime += 0.25
    if (Hood) tempTime += 0.25
    if (Board) tempTime += 0.5
    return tempTime

}

methods.calcMotorSize = async (LAWidth, OperatorTypeId, ProjectionID, awningType) => {
    let ArmQty = await methods.QtyOfArms(LAWidth, OperatorTypeId, ProjectionID, awningType)
    let ArmTorque = await table.GetArmTorque(ProjectionID)

    if (OperatorTypeId === "No Motor - Recover") {
        return "recover"
    } else if (OperatorTypeId === "No Motor - Hand Crank Only") {
        return "Hand Crank"
    } else {
        let MotorSize = ""
        if (ArmTorque * ArmQty <= 35) {
            MotorSize = "535"
        } else if (ArmTorque * ArmQty <= 50){
            MotorSize = "550"
        } else if (ArmTorque * ArmQty <= 60) {
            MotorSize = "660"
        } else if (ArmTorque * ArmQty <= 80) {
            MotorSize = "680"
        } else {
            MotorSize = "6100"
        }
        //Joe suggested on none summit to max out on 550 motor
        if ((awningType != "Summit") && ((MotorSize == "660") || (MotorSize == "680") || (MotorSize == "6100") ))
        { MotorSize = "550"}

        return await table.GetMotorName(OperatorTypeId, MotorSize)
    }
}

methods.QtyOfBrackets = async (LaWidthInches) => {
    if (LaWidthInches > 348)
        return 8
    if (LaWidthInches > 300)
        return 7
    if (LaWidthInches > 264)
        return 6
    if (LaWidthInches > 240)
        return 5
    if (LaWidthInches > 156)
        return 4
    return 3
}

module.exports = methods;


