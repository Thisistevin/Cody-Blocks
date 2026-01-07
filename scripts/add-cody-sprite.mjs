import * as fs from 'node:fs';
import * as fsPromises from 'node:fs/promises';
import * as pathUtil from 'node:path';
import { brotliCompress } from 'node:zlib';
import { computeMD5, computeSHA256 } from './lib.mjs';

const codyFolder = pathUtil.join(import.meta.dirname, '../cody-sem-fundo');
const spritesJsonPath = pathUtil.join(import.meta.dirname, '../node_modules/scratch-gui/src/lib/libraries/sprites.json');
const libraryFilesJsonPath = pathUtil.join(import.meta.dirname, 'library-files.json');
const distLibraryFilesPath = pathUtil.join(import.meta.dirname, '../dist-library-files');

// Função para calcular MD5 e SHA256 de um arquivo
const processAsset = async (filePath) => {
  const data = await fsPromises.readFile(filePath);
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  
  const md5 = computeMD5(buffer);
  const sha256 = computeSHA256(buffer);
  const extension = pathUtil.extname(filePath).slice(1); // Remove o ponto
  
  return {
    md5,
    sha256,
    extension,
    data: buffer,
    filename: pathUtil.basename(filePath)
  };
};

// Função para obter dimensões da imagem PNG
const getImageDimensions = async (filePath) => {
  // Para PNG, vamos usar uma abordagem simples
  // Você pode instalar 'pngjs' se precisar de dimensões precisas
  // Por enquanto, vamos usar valores padrão que você pode ajustar
  return { width: 200, height: 200 }; // Ajuste conforme necessário
};

const run = async () => {
  console.log('Processando sprites do Cody...');
  
  // Lista arquivos na pasta cody-sem-fundo
  const files = await fsPromises.readdir(codyFolder);
  const imageFiles = files.filter(f => f.endsWith('.png') || f.endsWith('.svg'));
  
  if (imageFiles.length === 0) {
    throw new Error('Nenhum arquivo de imagem encontrado em cody-sem-fundo');
  }
  
  // Valida que os arquivos esperados existem
  const requiredFiles = ['idle.png', 'happy.png'];
  const missingFiles = requiredFiles.filter(f => !imageFiles.includes(f));
  if (missingFiles.length > 0) {
    throw new Error(`Arquivos obrigatórios não encontrados: ${missingFiles.join(', ')}`);
  }
  
  console.log(`Encontrados ${imageFiles.length} costumes:`, imageFiles);
  
  // Ordena os arquivos: idle primeiro (padrão), depois os demais em ordem alfabética
  const sortedFiles = imageFiles.sort((a, b) => {
    if (a === 'idle.png') return -1;
    if (b === 'idle.png') return 1;
    return a.localeCompare(b);
  });
  
  console.log(`Ordem de processamento: ${sortedFiles.join(' -> ')}`);
  
  // Processa cada arquivo
  const costumes = [];
  const libraryAssets = [];
  
  for (const file of sortedFiles) {
    const filePath = pathUtil.join(codyFolder, file);
    console.log(`Processando ${file}...`);
    
    const asset = await processAsset(filePath);
    const dimensions = await getImageDimensions(filePath);
    
    // Determina bitmapResolution baseado no tamanho (2x = 2, 1x = 1)
    const bitmapResolution = 1; // Ajuste se suas imagens são 2x
    
    // Nome do costume (remove extensão e converte para lowercase)
    const costumeName = pathUtil.basename(file, pathUtil.extname(file)).toLowerCase();
    
    costumes.push({
      assetId: asset.md5,
      name: costumeName,
      bitmapResolution: bitmapResolution,
      md5ext: `${asset.md5}.${asset.extension}`,
      dataFormat: asset.extension,
      rotationCenterX: Math.floor(dimensions.width / 2),
      rotationCenterY: Math.floor(dimensions.height / 2)
    });
    
    // Adiciona ao library-files.json
    libraryAssets.push({
      src: `https://assets.scratch.mit.edu/${asset.md5}.${asset.extension}`,
      md5: asset.md5,
      sha256: asset.sha256
    });
    
    // Salva o arquivo comprimido em dist-library-files
    const compressedData = await new Promise((resolve, reject) => {
      brotliCompress(new Uint8Array(asset.data), (err, res) => {
        if (err) reject(err);
        else resolve(res);
      });
    });
    
    const outputPath = pathUtil.join(distLibraryFilesPath, `${asset.md5}.${asset.extension}.br`);
    await fsPromises.writeFile(outputPath, compressedData);
    console.log(`✓ Arquivo comprimido salvo: ${outputPath}`);
  }
  
  // Lê sprites.json atual
  const spritesJson = JSON.parse(await fsPromises.readFile(spritesJsonPath, 'utf-8'));
  
  // Verifica se Cody já existe
  const existingCodyIndex = spritesJson.findIndex(s => s.name === 'Cody');
  const codySprite = {
    name: 'Cody',
    tags: ['people', 'person', 'character'],
    isStage: false,
    variables: {},
    costumes: costumes,
    sounds: [
      {
        assetId: '83a9787d4cb6f3b7632b4ddfebf74367',
        name: 'pop',
        dataFormat: 'wav',
        format: '',
        rate: 44100,
        sampleCount: 1032,
        md5ext: '83a9787d4cb6f3b7632b4ddfebf74367.wav'
      }
    ],
    blocks: {}
  };
  
  if (existingCodyIndex >= 0) {
    console.log('Cody já existe, substituindo...');
    spritesJson[existingCodyIndex] = codySprite;
  } else {
    console.log('Adicionando novo sprite Cody...');
    spritesJson.unshift(codySprite); // Adiciona no início
  }
  
  // Valida que idle é o primeiro costume
  if (costumes[0]?.name !== 'idle') {
    console.warn('\n⚠️  AVISO: O costume "idle" não é o primeiro! Reordenando...');
    costumes.sort((a, b) => {
      if (a.name === 'idle') return -1;
      if (b.name === 'idle') return 1;
      return a.name.localeCompare(b.name);
    });
    codySprite.costumes = costumes;
    // Atualiza o sprite no array após reordenação
    if (existingCodyIndex >= 0) {
      spritesJson[existingCodyIndex] = codySprite;
    } else {
      spritesJson[0] = codySprite;
    }
  }
  
  // Salva sprites.json
  await fsPromises.writeFile(spritesJsonPath, JSON.stringify(spritesJson, null, 4));
  console.log(`✓ sprites.json atualizado`);
  
  // Atualiza library-files.json
  const libraryFiles = JSON.parse(await fsPromises.readFile(libraryFilesJsonPath, 'utf-8'));
  
  for (const asset of libraryAssets) {
    const existingIndex = libraryFiles.findIndex(a => a.md5 === asset.md5);
    if (existingIndex >= 0) {
      libraryFiles[existingIndex] = asset;
      console.log(`Asset ${asset.md5} já existe, atualizando...`);
    } else {
      libraryFiles.push(asset);
    }
  }
  
  // Ordena por MD5
  libraryFiles.sort((a, b) => a.md5.localeCompare(b.md5));
  
  await fsPromises.writeFile(libraryFilesJsonPath, JSON.stringify(libraryFiles, null, 2));
  console.log(`✓ library-files.json atualizado`);
  
  console.log('\n✅ Cody adicionado com sucesso!');
  console.log(`   Costumes (${costumes.length}): ${costumes.map(c => c.name).join(', ')}`);
  console.log(`   Costume padrão: ${costumes[0]?.name || 'N/A'}`);
  
  console.log('\nPróximos passos:');
  console.log('1. Verifique os valores de rotationCenterX e rotationCenterY nos costumes');
  console.log('2. Ajuste bitmapResolution se suas imagens são 2x (alta resolução)');
  console.log('3. Execute: node scripts/update-library-files.mjs (opcional, para regenerar)');
};

run()
  .catch(err => {
    console.error('Erro:', err);
    process.exit(1);
  });