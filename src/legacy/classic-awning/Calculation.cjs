let methods = {};

methods.Round = (dblValue, intDecimals, roundingOption = 0) => {
    if (intDecimals < 0)
        return 0;
    let dblPlacesFactor = Math.pow(10, intDecimals);
    let dlbRoundFactor;
    switch (roundingOption) {
        case 1:
            dlbRoundFactor = 1;
            break;
        case 2:
            dlbRoundFactor = 0;
            break;
        default:
            dlbRoundFactor = 0.5;
            break;
    }
    return Math.floor(dblValue * dblPlacesFactor + dlbRoundFactor) / dblPlacesFactor;
}

methods.RoundTO = (dblValue, dblRoundTo, roundingOption = 0) => {
    if (dblRoundTo === 0)
        return 0;
    let dblValueDiv = dblValue / dblRoundTo;
    let dblRoundedMutliple = methods.Round(dblValueDiv, 0, roundingOption);
    return dblRoundedMutliple * dblRoundTo;
}


methods.RoundTOFraction = (dbValue, intBase, roundingOption = 0) => {
    let letNegative = "";
    //   'Check for negative numbers
    if (intBase < 0)
        intBase *= -1;
    if (dbValue < 0) {
        letNegative = "-";
        dbValue *= -1;
    }
    let dbBase = 1.0 / intBase;

    //  'Round value to base factor
    let dbRoundedValue = methods.RoundTO(dbValue, dbBase, roundingOption);

    //   'Look to see if there a fractional amount
    if (methods.Round(dbValue, 0) === dbRoundedValue)
        return letNegative + dbRoundedValue;

    //  'Seperate whole number and fraction
    let intWholeNumber = Math.floor(methods.Round(dbValue, 0, 2));
    let dbRemainder = dbRoundedValue - intWholeNumber;

    //   'Set Numerator and Denominator
    let dbNumerator = methods.Round(dbRemainder / dbBase, 0);
    let dbDenominator = intBase;

    //    'See if franction can be reduced

    while (((dbNumerator / 2) === Math.floor(dbNumerator / 2)) && ((dbDenominator / 2) === Math.floor(dbDenominator / 2))) {
        dbNumerator /= 2;
        dbDenominator /= 2;
    }

    if (intWholeNumber > 0)
        return letNegative + intWholeNumber + "-" + dbNumerator + "/" + dbDenominator;

    else
        return letNegative + dbNumerator + "/" + dbDenominator;
}
module.exports = methods;


