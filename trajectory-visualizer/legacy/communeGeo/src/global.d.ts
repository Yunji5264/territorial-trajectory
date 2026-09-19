declare module "*.less";
declare module "*.json" {
    const value: any;
    export default value;
}
declare function require(module: string): any;
