function main(x: Array<number>) {

    x.sort((a, b) => { return a - b });
    for (let i = 0; i < x.length; i++) {
        if (x[i] == x[i + 1]) {
            console.log(x[i])
            return x[i];
        }
        break
    }
    console.log('no duplicates')
}

const x = [0, 1, 2];
main(x);