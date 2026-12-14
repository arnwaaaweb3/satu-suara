import algosdk from "algosdk";
import fs from "fs";
import path from "path";

// Algorand Client
const algodServer = "https://testnet-api.algonode.cloud";
const algodPort = 443;
const algodToken = "";

const algodClient = new algosdk.Algodv2(
  algodToken,
  algodServer,
  algodPort
);

// Relayer account
let relayerAccount: algosdk.Account | null = null;

// APP ID from env
let APP_ID = process.env.VOTING_APP_ID
  ? parseInt(process.env.VOTING_APP_ID)
  : 0;

/**
 * Get relayer account
 */
const getRelayerAccount = (): algosdk.Account => {
  if (relayerAccount) {
    return relayerAccount;
  }

  const mnemonic = process.env.RELAYER_MNEMONIC;

  if (!mnemonic) {
    throw new Error(
      "RELAYER_MNEMONIC environment variable not set."
    );
  }

  relayerAccount = algosdk.mnemonicToSecretKey(
    mnemonic
  );

  return relayerAccount;
};

/**
 * Compile TEAL file
 */
const compileTeal = async (
  filePath: string
): Promise<Uint8Array> => {

  const tealCode = fs.readFileSync(
    path.resolve(__dirname, filePath),
    "utf8"
  );

  const compiled = await algodClient
    .compile(tealCode)
    .do();

  return new Uint8Array(
    Buffer.from(
      compiled.result,
      "base64"
    )
  );
};

export function getAppId() {
  return APP_ID;
}

export function setAppId(id:number) {
  APP_ID = id;
}

/**
 * Deploy Voting Smart Contract
 */
export async function deployVotingApp(
  candidates:string[]
):Promise<number>{

  try {
    const account = getRelayerAccount();
    const params =
      await algodClient
      .getTransactionParams()
      .do();

    // Compile TEAL
    const approvalProgram =
      await compileTeal(
        "smart-contract/approval.teal"
      );

    const clearProgram =
      await compileTeal(
        "smart-contract/clear.teal"
      );

    const numGlobalInts =
      candidates.length;
    const numGlobalByteSlices =
      0;
    const numLocalInts =
      0;
    const numLocalByteSlices =
      0;

    const appArgs =
      candidates.map(
        candidate =>
          new Uint8Array(
            Buffer.from(
              candidate,
              "utf-8"
            )
          )
      );

    const txn =
      algosdk.makeApplicationCreateTxnFromObject({
        sender: account.addr,
        suggestedParams: params,
        onComplete:
          algosdk
          .OnApplicationComplete
          .NoOpOC,
        approvalProgram,
        clearProgram,
        numGlobalInts,
        numGlobalByteSlices,
        numLocalInts,
        numLocalByteSlices,
        appArgs
      });

    const signedTxn =
      txn.signTxn(
        account.sk
      );

    const txId =
      txn.txID();

    await algodClient
      .sendRawTransaction(
        signedTxn
      )
      .do();

    const confirmedTxn =
      await algosdk.waitForConfirmation(
        algodClient,
        txId,
        4
      );

    const appId =
      Number(
        confirmedTxn.applicationIndex
      );

    if(!appId){
      throw new Error(
        "Deployment failed. Missing Application ID"
      );
    }

    setAppId(appId);

    console.log(
      `Voting App deployed! APP ID: ${appId}`
    );

    return appId;

  }catch(err){

    console.error(
      "Error deploying application:",
      err
    );
    throw err;
  }
}

/**
 * Cast Vote
 */
export const callVotingApp =
async(
  candidate:string
):Promise<string>=>{
  try{
    const account =
      getRelayerAccount();

    if(!APP_ID){

      throw new Error(
        "Application not deployed yet!"
      );
    }

    const params =
      await algodClient
      .getTransactionParams()
      .do();

    const appArgs = [
      new Uint8Array(
        Buffer.from(
          candidate,
          "utf-8"
        )
      )
    ];

    const txn =
      algosdk.makeApplicationNoOpTxnFromObject({
        sender:account.addr,
        suggestedParams:params,
        appIndex:APP_ID,
        appArgs
      });

    const signedTxn =
      txn.signTxn(
        account.sk
      );

    const txId =
      txn.txID();

    await algodClient
      .sendRawTransaction(
        signedTxn
      )
      .do();

    await algosdk.waitForConfirmation(
      algodClient,
      txId,
      4
    );

    console.log(
      `Vote ${candidate} sent! TxID: ${txId}`
    );

    return txId;
  }catch(err){
    console.error(
      "Error calling application:",
      err
    );
    throw err;
  }
};

/**
 * Read Voting Result
 */
export const getVotingResults =
async():
Promise<{[key:string]:number}>=>{
  try{
    if(!APP_ID){
      throw new Error(
        "Application not deployed yet!"
      );
    }

    const appInfo =
      await algodClient
      .getApplicationByID(
        APP_ID
      )
      .do();

    const globalState =
      appInfo.params
      ?.globalState ?? [];

    const results:
    {[key:string]:number} = {};

    for(
      const state of globalState
    ){

      const key =
        Buffer.from(
          state.key
        ).toString("utf8");

      const value =
        Number(
          state.value?.uint ?? 0
        );

      results[key] = value;

    }
    console.log(
      "Voting Result:",
      results
    );

    return results;

  }catch(err){
    console.error(
      "Error fetching result:",
      err
    );
    throw err;
  }
};